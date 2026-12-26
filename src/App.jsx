import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";
import {
  Archive, ArrowLeft, ArrowUpRight, ArrowDownToLine, AtSign, Bell, Bookmark, CalendarDays,
  Check, CheckCheck, ChevronDown, CircleHelp, Clock3, Copy, FileText,
  Forward, Heart, Image, Leaf, ListChecks, LockKeyhole, LogOut, MessageCircle,
  Mic, Play, Pause, ArrowDown, MoreHorizontal, MoreVertical, Paperclip, Pencil, Pin, Plus, Reply,
  Search, Send, Settings, ShieldCheck, Smile, Sparkles, Trash2, UserPlus,
  UserRound, Users, Volume2, VolumeX, X, Palette, Camera, Link2, Menu, Phone, Video,
  CalendarPlus, FolderHeart, FileUp, Square, CircleCheck, Info, CheckCircle2, Sun, Moon
} from "lucide-react";
import "@fontsource/dm-sans/400.css";
import "@fontsource/dm-sans/500.css";
import "@fontsource/dm-sans/600.css";
import "@fontsource/dm-sans/700.css";
import "@fontsource/manrope/600.css";
import "@fontsource/manrope/700.css";
import "./styles.css";
import { TodayPage, NoticeboardPage, PublicProfilePage, IdentityCard, AvailabilityPanel } from "./PlusFeatures.jsx";
import { decodeVapidKey, registerMorrowWorker } from "./pwa.js";
import { API_BASE_URL, apiUrl, resolveApiPayload } from "./network.js";
import { useCallSystem, CallOverlay } from "./Call.jsx";

const EMOJIS = ["❤️", "😂", "✨", "👍", "🥹", "🎉", "☀️", "🤔"];
const EMPTY_DATA = { conversations: [], contacts: [], saved: [], events: [], tasks: [], memories: [], scheduled: [], reminders: [], dailyNotes: [], sessions: [] };
const APP_VERSION_CODE = Number(import.meta.env.VITE_APP_VERSION_CODE || 2);
const APP_VERSION_NAME = import.meta.env.VITE_APP_VERSION_NAME || "0.4.0";
const UPDATE_MANIFEST_URL = String(import.meta.env.VITE_UPDATE_MANIFEST_URL || "/update-manifest.json");
const THEME_OPTIONS = [{id:"prism",label:"Prism",detail:"Vivid light",icon:Sparkles},{id:"meadow",label:"Meadow",detail:"Fresh light",icon:Sun},{id:"midnight",label:"Midnight",detail:"Deep dark",icon:Moon}];

async function api(url, options = {}) {
  const headers = { ...(options.body instanceof FormData ? {} : { "Content-Type": "application/json" }), ...(options.headers || {}) };
  const response = await fetch(apiUrl(url), { ...options, credentials: API_BASE_URL ? "include" : "same-origin", signal: options.signal || AbortSignal.timeout(12000), headers });
  const result = response.status === 204 ? {} : await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Something went wrong.");
  return resolveApiPayload(result);
}
const fmtTime = (value) => value ? new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
const fmtDay = (value) => value ? new Date(value).toLocaleDateString([], { month: "short", day: "numeric" }) : "";
const toLocalInput = (value) => { const date=new Date(value); date.setMinutes(date.getMinutes()-date.getTimezoneOffset()); return date.toISOString().slice(0,16); };
const relativeTime = (value) => {
  if (!value) return "";
  const day = new Date(value).toDateString() === new Date().toDateString();
  return day ? fmtTime(value) : fmtDay(value);
};
const initials = (name = "") => name.split(/\s+/).slice(0, 2).map((part) => part[0] || "").join("").toUpperCase() || "?";
const avatarColor = (name = "") => ["sage", "blue", "peach", "lavender", "mint", "yellow"][name.split("").reduce((n, c) => n + c.charCodeAt(0), 0) % 6];
const callLabel = (message) => {
  try {
    const info = JSON.parse(message.content || "{}");
    const kind = info.type === "video" ? "Video call" : "Voice call";
    if (info.status === "missed" || info.status === "busy") return kind + " · missed";
    if (info.status === "declined") return kind + " · declined";
    if (info.duration) return kind + " · " + Math.floor(info.duration / 60) + ":" + String(info.duration % 60).padStart(2, "0");
    return kind;
  } catch { return "Call"; }
};
const previewText = (message) => !message ? "Start a conversation" : message.kind === "image" ? "Shared a photo" : message.kind === "voice" ? "Sent a voice message" : message.kind === "file" ? "Shared a file" : message.kind === "call" ? callLabel(message) : message.content;
const dataUrl = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = reject;
  reader.readAsDataURL(file);
});
function RichText({ value }) {
  const parts = String(value || "").split(/(https?:\/\/[^\s]+)/g);
  return <>{parts.map((part,index)=>/^https?:\/\//.test(part)?<a key={index} href={part} target="_blank" rel="noreferrer" className="message-link">{part}</a>:part)}</>;
}

function Avatar({ name = "", size = "", online = false, color, avatarUrl }) {
  return <span className={"avatar avatar--" + (color || avatarColor(name)) + (size ? " avatar--" + size : "")}>
    {avatarUrl ? <img src={avatarUrl} alt="" /> : initials(name)}
    {online && <i className="avatar-presence" />}
  </span>;
}
function VoicePlayer({ src }) {
  const audioRef=useRef(null);
  const [duration,setDuration]=useState(0);
  const [current,setCurrent]=useState(0);
  const [playing,setPlaying]=useState(false);
  const [speed,setSpeed]=useState(1);
  const bars=[8,13,19,12,23,16,10,20,27,15,11,22,17,26,13,19,9,23,16,12,25,17,10,21,14,26,18,11,22,15,9,19,13,24,16,10];
  useEffect(()=>{
    const audio=audioRef.current;if(!audio)return;
    const time=()=>setCurrent(audio.currentTime||0);
    const meta=()=>setDuration(Number.isFinite(audio.duration)?audio.duration:0);
    const ended=()=>{setPlaying(false);setCurrent(0);};
    audio.addEventListener("timeupdate",time);audio.addEventListener("loadedmetadata",meta);audio.addEventListener("ended",ended);
    return()=>{audio.removeEventListener("timeupdate",time);audio.removeEventListener("loadedmetadata",meta);audio.removeEventListener("ended",ended);};
  },[src]);
  useEffect(()=>{if(audioRef.current)audioRef.current.playbackRate=speed;},[speed]);
  async function toggle(){const audio=audioRef.current;if(!audio)return;if(audio.paused){try{await audio.play();setPlaying(true);}catch{setPlaying(false);}}else{audio.pause();setPlaying(false);}}
  function seek(event){const audio=audioRef.current;if(!audio||!duration)return;const rect=event.currentTarget.getBoundingClientRect();audio.currentTime=Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width))*duration;}
  const format=(value)=>{const n=Math.max(0,Math.floor(value||0));return Math.floor(n/60)+":"+String(n%60).padStart(2,"0");};
  const progress=duration?current/duration:0;
  return <div className="voice-player">
    <audio ref={audioRef} src={src} preload="metadata"/>
    <button className="voice-play" aria-label={playing?"Pause voice message":"Play voice message"} onClick={toggle}>{playing?<Pause size={15}/>:<Play size={15}/>}</button>
    <div className="voice-player-main">
      <button className="voice-wave" aria-label="Seek voice message" onClick={seek}>
        {bars.map((height,index)=><i key={index} className={index/bars.length<progress?"played":""} style={{height:height+"px"}}/>)}
      </button>
      <span className="voice-time">{format(current)} <span>·</span> {format(duration)}</span>
    </div>
    <button className="voice-speed" aria-label="Playback speed" title="Playback speed" onClick={()=>setSpeed(value=>value===1?1.5:value===1.5?2:1)}>{speed}×</button>
  </div>;
}

function Notice({ children, onClose }) {
  return <div className="toast"><Check size={16} />{children}<button aria-label="Dismiss" onClick={onClose}><X size={14} /></button></div>;
}
function EmptyState({ icon: Icon = MessageCircle, title, detail, action, onAction }) {
  return <div className="empty-state"><span className="empty-icon"><Icon size={23} /></span><b>{title}</b><p>{detail}</p>{action && <button className="primary-button empty-action" onClick={onAction}>{action}</button>}</div>;
}
function NavItem({ active, icon: Icon, label, count, onClick }) {
  return <button className={"nav-item" + (active ? " nav-item--active" : "")} onClick={onClick}>
    <Icon size={18} strokeWidth={1.8} /><span>{label}</span>{count > 0 && <span className="nav-count">{count}</span>}
  </button>;
}

function ThemePicker({theme,onChange,compact=false}) { return <div className={"theme-picker"+(compact?" theme-picker--compact":"")} role="group" aria-label="Color theme">{THEME_OPTIONS.map(option=>{const Icon=option.icon;return <button key={option.id} type="button" className={"theme-choice"+(theme===option.id?" theme-choice--active":"")} data-theme-choice={option.id} aria-pressed={theme===option.id} onClick={()=>onChange(option.id)}><span className={"theme-swatch theme-swatch--"+option.id}><Icon size={16}/></span><span><b>{option.label}</b>{!compact&&<small>{option.detail}</small>}</span>{theme===option.id&&<Check size={15} className="theme-choice-check"/>}</button>;})}</div>;}

function AuthScreen({ onAuthed, theme, onThemeChange }) {
  const [mode, setMode] = useState("login");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const result = mode === "login"
        ? await api("/api/auth/login", { method: "POST", body: JSON.stringify({ identity: name, password }) })
        : await api("/api/auth/register", { method: "POST", body: JSON.stringify({ name, password }) });
      onAuthed(result.user);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  return <div className="auth-page">
    <div className="auth-side">
      <div className="brand-lockup"><span className="brand-mark"><Leaf size={19} /></span><span className="brand-name">morrow<span>.</span></span></div>
      <div className="auth-message"><span className="eyebrow">A LITTLE SPACE TO CATCH UP</span><h1>Stay close.<br/><em>Feel at home.</em></h1><p>A calmer place for everyday conversations, little plans, and the people who matter.</p><div className="auth-orbit"><span><MessageCircle size={18}/></span><i/><b/><small>here, together</small></div></div>
      <div className="auth-footer"><ShieldCheck size={14}/> Your conversations, your circle.</div>
    </div>
    <div className="auth-form-side">
      <div className="auth-theme-control"><span className="eyebrow">APPEARANCE</span><ThemePicker theme={theme} onChange={onThemeChange} compact/></div>
      <form className="auth-card" onSubmit={submit}>
        <span className="eyebrow">{mode === "login" ? "WELCOME BACK" : "MAKE YOURSELF AT HOME"}</span>
        <h2>{mode === "login" ? "Good to see you." : "A space of your own."}</h2>
        <p>{mode === "login" ? "Enter your name and password to continue." : "Choose a name and password to create your space."}</p>
        <label>Name<input value={name} onChange={(e) => setName(e.target.value.trimStart().toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0,24))} autoComplete="username" placeholder="yourname" required minLength={3} maxLength={24} pattern="[a-z0-9_]{3,24}" title="Use 3–24 letters, numbers, or underscores."/></label>
        <label>Password<div className="input-with-icon"><LockKeyhole size={17}/><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === "login" ? "current-password" : "new-password"} placeholder="At least 8 characters" required minLength={8} maxLength={128}/></div></label>
        {error && <div className="form-error">{error}</div>}
        <button className="primary-button auth-submit" disabled={busy}>{busy ? "One moment..." : mode === "login" ? "Continue" : "Create account"} <ArrowUpRight size={17}/></button>
        <div className="auth-switch">{mode === "login" ? "New to Morrow?" : "Already have a space?"} <button type="button" onClick={() => {setMode(mode === "login" ? "register" : "login");setError("");}}>{mode === "login" ? "Create an account" : "Back to sign in"}</button></div>
        <small className="demo-hint">Names are unique. No email address or external account is needed.</small>
      </form>
    </div>
  </div>;
}

function ThreadRow({ conversation, active, onClick, onAction }) {
  const [menu, setMenu] = useState(false);
  const title = conversation.name;
  return <div className={"thread-row-wrap" + (active ? " is-active" : "")}>
    <button className={"thread-row" + (active ? " thread-row--active" : "")} onClick={onClick}>
      <Avatar name={title} color={conversation.accent || avatarColor(title)} online={!conversation.isGroup && conversation.members?.some(m => m.role !== "owner" && m.online)}/>
      <span className="thread-copy">
        <span className="thread-top"><b>{title}</b><time>{relativeTime(conversation.lastMessage?.createdAt)}</time></span>
        <span className="thread-bottom"><span>{previewText(conversation.lastMessage)}</span>{conversation.unread > 0 && <i>{conversation.unread}</i>}</span>
      </span>
    </button>
    <button className="thread-more" aria-label={"Options for " + title} onClick={() => setMenu(!menu)}><MoreHorizontal size={17}/></button>
    {menu && <div className="thread-menu">
      <button onClick={() => {onAction("pinned",!conversation.pinned);setMenu(false);}}><Pin size={14}/>{conversation.pinned ? "Unpin" : "Pin"}</button>
      <button onClick={() => {onAction("muted",!conversation.muted);setMenu(false);}}>{conversation.muted ? <Volume2 size={14}/> : <VolumeX size={14}/>} {conversation.muted ? "Unmute" : "Mute"}</button>
      <button onClick={() => {onAction("archived",!conversation.archived);setMenu(false);}}><Archive size={14}/>{conversation.archived ? "Restore" : "Archive"}</button>
    </div>}
  </div>;
}

function MessageItem({ message, user, onReply, onEdit, onDelete, onSave, onForward, onReact, onRemind, onPin, onSelect, selected, showAuthor=true, grouped=false }) {
  const [menu, setMenu] = useState(false);
  const [reactions, setReactions] = useState(false);
  const [actionsOpen,setActionsOpen]=useState(false);
  const mine = message.senderId === user.id;
  const isDeleted = message.kind === "deleted";
  return <div className={"message-row message-row--" + (mine ? "me" : "them") + (grouped?" message-row--grouped":"") + (selected?" message-row--selected":"") + (actionsOpen?" message-row--actions-open":"")}>
    {!mine && showAuthor && <span className="message-author">{message.sender}</span>}
    {message.reply && <div className="reply-quote"><b>{message.reply.sender}</b><span>{message.reply.content}</span></div>}
    <div className={"message-bubble" + (isDeleted ? " message-deleted" : "")} onClick={()=>setActionsOpen(open=>!open)}>
      {message.attachment?.mime?.startsWith("image/") && <a className="attachment-image" href={message.attachment.url} target="_blank" rel="noreferrer"><img src={message.attachment.url} alt={message.attachment.name}/></a>}
      {message.attachment?.mime?.startsWith("audio/") && <div className="voice-attachment"><VoicePlayer src={message.attachment.url}/></div>}
      {message.attachment && !message.attachment.mime?.startsWith("image/") && !message.attachment.mime?.startsWith("audio/") && <a className="file-attachment" href={message.attachment.url} target="_blank" rel="noreferrer" download><FileText size={19}/><span><b>{message.attachment.name}</b><small>{(message.attachment.size/1024).toFixed(0)} KB · Download</small></span><ArrowUpRight size={15}/></a>}
      {message.content && !["image","voice","file"].includes(message.kind) && <p><RichText value={message.content}/></p>}
      <div className="message-meta"><span>{fmtTime(message.createdAt)}</span>{message.edited && <span>edited</span>}{mine && (message.readBy>0 ? <CheckCheck size={13} title={message.readBy+" read"}/> : <Check size={13} title="Sent"/> )}</div>
    </div>
    {message.reactions?.length > 0 && <div className="reaction-list" onClick={()=>setActionsOpen(true)}>{message.reactions.map(r => <button key={r.emoji} className={r.mine ? "reaction-chip mine" : "reaction-chip"} onClick={() => onReact(message,r.emoji)}>{r.emoji} {r.count}</button>)}</div>}
    {!isDeleted && <div className="message-actions">
      <button aria-label="Reply" title="Reply" onClick={() => onReply(message)}><Reply size={14}/></button>
      <button aria-label="React" title="React" onClick={() => setReactions(!reactions)}><Smile size={14}/></button>
      <button aria-label="More message actions" title="More" onClick={() => setMenu(!menu)}><MoreHorizontal size={15}/></button>
      {reactions && <div className="reaction-picker">{EMOJIS.map(emoji => <button key={emoji} onClick={() => {onReact(message,emoji);setReactions(false);}}>{emoji}</button>)}</div>}
      {menu && <div className="message-menu">
        <button onClick={() => {onReply(message);setMenu(false);}}><Reply size={14}/>Reply</button>
        <button onClick={() => {onSave(message);setMenu(false);}}><Bookmark size={14}/>{message.bookmarked ? "Remove saved" : "Save message"}</button>
        <button onClick={() => {onPin(message);setMenu(false);}}><Pin size={14}/>{message.pinned ? "Unpin from noticeboard" : "Pin to noticeboard"}</button>
        <button onClick={() => {onRemind(message);setMenu(false);}}><Clock3 size={14}/>Remind me later</button>
        <button onClick={() => {navigator.clipboard?.writeText(message.content || message.attachment?.name || "");setMenu(false);}}><Copy size={14}/>Copy</button>
        <button onClick={() => {onForward(message);setMenu(false);}}><Forward size={14}/>Forward</button>
        <button onClick={() => {onSelect(message);setMenu(false);}}><CheckCircle2 size={14}/>{selected?"Unselect":"Select message"}</button>
        {mine && <><button onClick={() => {onEdit(message);setMenu(false);}}><Pencil size={14}/>Edit</button><button className="danger-menu" onClick={() => {onDelete(message);setMenu(false);}}><Trash2 size={14}/>Delete</button></>}
      </div>}
    </div>}
  </div>;
}

function CallPill({ message }) {
  let info = {};
  try { info = JSON.parse(message.content || "{}"); } catch { /* plain text */ }
  const video = info.type === "video";
  const base = video ? "Video call" : "Voice call";
  let detail = "";
  if (info.status === "missed") detail = " · no answer";
  else if (info.status === "declined") detail = " · declined";
  else if (info.status === "busy") detail = " · busy";
  else if (info.duration) detail = " · " + Math.floor(info.duration / 60) + ":" + String(info.duration % 60).padStart(2, "0");
  return <div className="call-log-pill" title={base + detail + " · " + fmtTime(message.createdAt)}>
    <span className="call-log-icon">{video ? <Video size={14} /> : <Phone size={14} />}</span>
    <span>{base}{detail}</span>
    <time>{fmtTime(message.createdAt)}</time>
  </div>;
}

function PollCard({ message, onVote }) {
  const poll = message.poll;
  const [selected, setSelected] = useState(poll?.options?.filter(o => o.mine).map(o => o.id) || []);
  if (!poll) return <div className="poll-card"><b>{message.content}</b><small>Poll details unavailable.</small></div>;
  const total = poll.options.reduce((n,o) => n + o.votes, 0);
  return <div className="poll-card">
    <div className="poll-card-heading"><span className="poll-icon"><ListChecks size={17}/></span><span><b>{poll.question}</b><small>{poll.multiple ? "Choose as many as you like" : "Choose one"} · {poll.closed ? "Closed" : "Poll"}</small></span></div>
    <div className="poll-options">{poll.options.map(option => {
      const checked = selected.includes(option.id);
      const pct = total ? Math.round(option.votes / total * 100) : 0;
      return <button key={option.id} className={"poll-option" + (checked ? " selected" : "")} onClick={() => setSelected(cur => poll.multiple ? (checked ? cur.filter(x => x!==option.id) : [...cur,option.id]) : [option.id])} disabled={poll.closed}>
        <span className="poll-option-label"><i className={checked ? "radio-dot checked" : "radio-dot"}/>{option.label}<small>{option.votes}</small></span>
        <span className="poll-meter"><i style={{width:pct+"%"}}/></span>
      </button>;
    })}</div>
    <div className="poll-footer"><span>{total} votes</span><button disabled={poll.closed || !selected.length} onClick={() => onVote(poll.id,selected)}>Vote</button></div>
  </div>;
}

function ConversationView({ conversation, user, data, onSend, onAttach, onVoice, onReply, onSchedule, onRemind, replyTo, setReplyTo, onMessageAction, onBulkDelete, onVote, onOpenSettings, onOpenShared, onOpenBoard, onOpenPoll, onOpenEvent, onBack, onCall, draft, setDraft, busy, unreadAfter, voiceDraft, onSendVoice, onDiscardVoice, onTyping, typingUsers, connected }) {
  const endRef = useRef(null);
  const bodyRef = useRef(null);
  const inputRef = useRef(null);
  const nearBottomRef = useRef(true);
  const [showJump,setShowJump]=useState(false);
  const [selectedIds,setSelectedIds]=useState([]);
  useEffect(()=>setSelectedIds([]),[conversation?.id]);
  const selectedMessages=(conversation?.messages||[]).filter(m=>selectedIds.includes(m.id));
  const ownedSelected=selectedMessages.filter(m=>m.senderId===user?.id);
  useEffect(() => {
    if(nearBottomRef.current) {
      endRef.current?.scrollIntoView({ behavior:"smooth",block:"end" });
      setShowJump(false);
    } else setShowJump(true);
  }, [conversation?.messages?.length]);
  useEffect(() => {
    nearBottomRef.current=true;
    setShowJump(false);
    endRef.current?.scrollIntoView({behavior:"auto",block:"end"});
  }, [conversation?.id]);
  function handleBodyScroll(event) {
    const node=event.currentTarget;
    const near=node.scrollHeight-node.scrollTop-node.clientHeight<140;
    nearBottomRef.current=near;
    setShowJump(!near);
  }
  if (!conversation) return <div className="conversation-panel"><EmptyState title="Choose a conversation" detail="Your people are just a message away."/></div>;
  const messages = conversation.messages || [];
  function keyDown(event) {
    if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); onSend(); }
  }
  return <section className={"conversation-panel conversation-panel--" + (conversation.accent || "sage")}>
    <header className="conversation-header">
      <button className="back-button" aria-label="Back to conversations" onClick={onBack}><ArrowLeft size={20}/></button>
      <Avatar name={conversation.name} color={conversation.accent}/>
      <div className="conversation-person"><b>{conversation.name}</b><span>{!connected ? "Reconnecting…" : typingUsers?.length ? (typingUsers.length===1 ? typingUsers[0]+" is typing…" : "A few people are typing…") : conversation.isGroup ? conversation.members.length + " people · " + (conversation.description || "A little space together") : conversation.members.find(m=>m.id!==user.id)?.status || "Your conversation"}</span></div>
      {selectedIds.length>0 ? <div className="selection-toolbar"><span>{selectedIds.length} selected</span><button disabled={!ownedSelected.length} onClick={()=>onBulkDelete(ownedSelected).then(()=>setSelectedIds([]))}><Trash2 size={15}/> Delete mine</button><button title="Clear selection" onClick={()=>setSelectedIds([])}><X size={16}/></button></div> :
      <div className="conversation-actions">
        {!conversation.isGroup && <button className="icon-button" title="Voice call" aria-label="Start a voice call" onClick={() => onCall && onCall(false)}><Phone size={18} /></button>}
        {!conversation.isGroup && <button className="icon-button" title="Video call" aria-label="Start a video call" onClick={() => onCall && onCall(true)}><Video size={18} /></button>}
        <button className="icon-button" title="Noticeboard" onClick={onOpenBoard}><Pin size={18}/></button>
        <button className="icon-button" title="Shared space" onClick={onOpenShared}><FolderHeart size={18}/></button>
        <button className="icon-button" title="Create poll" onClick={onOpenPoll}><ListChecks size={18}/></button>
        <button className="icon-button" title="Create event" onClick={onOpenEvent}><CalendarPlus size={18}/></button>
        <button className="icon-button" title="Conversation details" onClick={onOpenSettings}><Settings size={18}/></button>
      </div>}
    </header>
    <div ref={bodyRef} onScroll={handleBodyScroll} className={"conversation-body wallpaper-" + (conversation.wallpaper || "plain")}>
      {messages.length === 0 && <div className="conversation-welcome"><span><Leaf size={21}/></span><b>A fresh little start.</b><p>Send the first message and say hello.</p></div>}
      {messages.map((message,index) => {
        const previous = messages[index-1];
        const dayChanged = !previous || new Date(previous.createdAt).toDateString() !== new Date(message.createdAt).toDateString();
        const grouped = Boolean(previous && !dayChanged && previous.senderId===message.senderId && message.createdAt-previous.createdAt<5*60000);
        const showUnread = Boolean(unreadAfter && message.senderId!==user.id && message.createdAt>unreadAfter && !messages.slice(0,index).some(m=>m.senderId!==user.id&&m.createdAt>unreadAfter));
        return <React.Fragment key={message.id}>
          {dayChanged && <div className="message-date"><span>{new Date(message.createdAt).toDateString()===new Date().toDateString()?"TODAY":fmtDay(message.createdAt).toUpperCase()}</span></div>}
          {showUnread && <div className="unread-divider"><span>NEW MESSAGES</span></div>}
          {message.kind === "poll" ? <div className={"message-row message-row--" + (message.senderId===user.id?"me":"them")}><PollCard message={message} onVote={onVote}/></div> :
           message.kind === "event" ? <div className={"message-row message-row--" + (message.senderId===user.id?"me":"them")}><div className="event-message"><CalendarDays size={17}/><div><b>{message.content}</b><small>See the shared events in this conversation's space.</small></div></div></div> :
           message.kind === "memory" ? <div className={"message-row message-row--" + (message.senderId===user.id?"me":"them")}><div className="memory-message"><Heart size={16}/><span>{message.content}</span>{message.attachment?.mime?.startsWith("image/")&&<a href={message.attachment.url} target="_blank" rel="noreferrer"><img src={message.attachment.url} alt={message.attachment.name}/></a>}</div></div> :
           message.kind === "call" ? <div className="call-log-row"><CallPill message={message} /></div> :
           <MessageItem message={message} user={user} showAuthor={!grouped} grouped={grouped} selected={selectedIds.includes(message.id)} onSelect={(m)=>setSelectedIds(current=>current.includes(m.id)?current.filter(x=>x!==m.id):[...current,m.id])} onReply={setReplyTo} onEdit={(m)=>onMessageAction("edit",m)} onDelete={(m)=>onMessageAction("delete",m)} onSave={(m)=>onMessageAction("save",m)} onForward={(m)=>onMessageAction("forward",m)} onReact={(m,emoji)=>onMessageAction("react",m,emoji)} onRemind={onRemind} onPin={m=>onMessageAction("pin",m)}/>}
        </React.Fragment>;
      })}
      <div ref={endRef}/>
      {showJump && <button className="jump-latest" onClick={()=>{nearBottomRef.current=true;endRef.current?.scrollIntoView({behavior:"smooth",block:"end"});setShowJump(false);}}><ArrowDown size={14}/> Latest message</button>}
    </div>
    <div className="composer-wrap">
      {replyTo && <div className="replying-to"><Reply size={14}/><span><b>Replying to {replyTo.sender}</b><small>{replyTo.content}</small></span><button aria-label="Cancel reply" onClick={()=>setReplyTo(null)}><X size={15}/></button></div>}
      {typingUsers?.length>0 && <div className="typing-indicator"><i/><i/><i/><span>{typingUsers.length===1?typingUsers[0]+" is typing":"A few people are typing"}</span></div>}
      {voiceDraft ? <div className="voice-preview"><div className="voice-preview-copy"><b>Voice message preview</b><VoicePlayer src={voiceDraft.url}/></div><button className="voice-discard" title="Discard recording" onClick={onDiscardVoice}><X size={17}/></button><button className="send-button" aria-label="Send voice message" onClick={onSendVoice} disabled={busy}><Send size={17}/></button></div> : <div className="composer">
        <input id="morrow-attach" className="visually-hidden" type="file" onChange={onAttach} accept="image/*,audio/*,video/*,.pdf,.doc,.docx,.txt,.zip"/>
        <button className="composer-tool" title="Attach a file" onClick={()=>document.getElementById("morrow-attach")?.click()}><Paperclip size={19}/></button>
        <button className="composer-tool composer-extra" title="Create a poll" onClick={onOpenPoll}><ListChecks size={18}/></button>
        <button className="composer-tool composer-extra" title="Create an event" onClick={onOpenEvent}><CalendarPlus size={18}/></button>
        <button className="composer-tool composer-extra schedule-composer-tool" title="Schedule this message" onClick={onSchedule} disabled={!draft.trim()}><Clock3 size={18}/></button>
        <textarea ref={inputRef} rows="1" value={draft} onChange={e=>{setDraft(e.target.value);if(e.target.value.trim())onTyping?.();}} onKeyDown={keyDown} placeholder="Write something nice..."/>
        <div className="composer-actions">
          <button className="composer-tool record-button" title="Record a voice message" onClick={onVoice}><Mic size={18}/></button>
          <button className="send-button" aria-label="Send message" onClick={onSend} disabled={!draft.trim() || busy}><Send size={17}/></button>
        </div>
      </div>}
      {!voiceDraft && <div className="composer-hint">Enter to send <span>·</span> Shift + Enter for a new line</div>}
    </div>
  </section>;
}

function PageHeader({ eyebrow, title, detail, action, onAction }) {
  return <div className="page-header"><div><span className="eyebrow">{eyebrow}</span><h1>{title}</h1><p>{detail}</p></div>{action && <button className="new-button" onClick={onAction}><Plus size={19}/></button>}</div>;
}

function Modal({ modal, close, data, active, user, submit, update, toastError }) {
  const [fields, setFields] = useState(modal?.initial || {});
  const [selected, setSelected] = useState([]);
  const [memoryFile, setMemoryFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (key,value) => setFields(current=>({...current,[key]:value}));
  if (!modal) return null;
  async function run() {
    setBusy(true);
    try {
      let payload=fields;
      if(modal.type==="memory"&&memoryFile) payload={...fields,file:{filename:memoryFile.name,mime:memoryFile.type||"application/octet-stream",data:await dataUrl(memoryFile)}};
      await submit(modal.type,payload,selected); close();
    } catch (e) { toastError(e.message); }
    finally { setBusy(false); }
  }
  const contacts = data.people || data.contacts || [];
  const title = {
    newChat:"Start a conversation", group:"Bring people together", poll:"Ask the group", event:"Make a little plan",
    memory:"Save a shared memory", settings:"Conversation details", forward:"Forward message", addContact:"Find someone by username", schedule:"Schedule a message", reminder:"Remind me later"
  }[modal.type] || "A little something";
  return <div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&close()}>
    <div className="new-modal">
      <div className="modal-head"><div><span className="eyebrow">MORROW · YOUR SPACE</span><h2>{title}</h2></div><button className="icon-button" aria-label="Close" onClick={close}><X size={19}/></button></div>
      {modal.type==="newChat" && <><p className="modal-description">Choose someone from Morrow to start a conversation.</p><div className="modal-people">{contacts.map(person=><button className="person-row" key={person.id} onClick={()=>submit("newChat",{personId:person.id}).then(close).catch(e=>toastError(e.message))}><Avatar name={person.name} online={person.online}/><span className="row-copy"><b>{person.name}</b><small>@{person.username}</small></span><ArrowUpRight size={16}/></button>)}</div><button className="text-button" onClick={()=>update("modal",{type:"addContact"})}><UserPlus size={15}/> Add a person by username</button></>}
      {modal.type==="group" && <><p className="modal-description">Give your group a name, then choose who belongs in it.</p><label>Group name<input className="modal-input" autoFocus value={fields.name||""} onChange={e=>set("name",e.target.value)} placeholder="Sunday people"/></label><div className="select-people">{contacts.map(person=><label className="select-person" key={person.id}><input type="checkbox" checked={selected.includes(person.id)} onChange={e=>setSelected(cur=>e.target.checked?[...cur,person.id]:cur.filter(x=>x!==person.id))}/><Avatar name={person.name}/><span><b>{person.name}</b><small>@{person.username}</small></span></label>)}</div><button className="primary-button" disabled={busy||!fields.name?.trim()||!selected.length} onClick={run}>Create group <ArrowUpRight size={16}/></button></>}
      {modal.type==="poll" && <><p className="modal-description">A quick way to make a decision together.</p><label>Question<input className="modal-input" value={fields.question||""} onChange={e=>set("question",e.target.value)} placeholder="Where should we go?"/></label><div className="modal-options">{(fields.options||["",""]).map((opt,i)=><input key={i} className="modal-input" value={opt} onChange={e=>set("options",fields.options.map((x,j)=>i===j?e.target.value:x))} placeholder={"Option "+(i+1)}/>)}</div><button className="text-button" onClick={()=>set("options",[...(fields.options||[]),""])}><Plus size={15}/> Add another option</button><label className="check-label"><input type="checkbox" checked={Boolean(fields.multiple)} onChange={e=>set("multiple",e.target.checked)}/> Allow multiple choices</label><button className="primary-button" disabled={busy||!fields.question?.trim()||(fields.options||[]).filter(Boolean).length<2} onClick={run}>Create poll</button></>}
      {modal.type==="event" && <><p className="modal-description">Put a date on the calendar. Everyone in this conversation can respond.</p><label>What are we doing?<input className="modal-input" value={fields.title||""} onChange={e=>set("title",e.target.value)} placeholder="A slow Sunday together"/></label><label>When?<input className="modal-input" type="datetime-local" value={fields.startsAt||""} onChange={e=>set("startsAt",e.target.value)}/></label><label>Where?<input className="modal-input" value={fields.location||""} onChange={e=>set("location",e.target.value)} placeholder="A place or meeting point"/></label><label>Notes<textarea className="modal-input modal-textarea" value={fields.description||""} onChange={e=>set("description",e.target.value)} placeholder="Anything people should know?"/></label><button className="primary-button" disabled={busy||!fields.title?.trim()||!fields.startsAt} onClick={run}>Create event</button></>}
      {modal.type==="schedule" && <><p className="modal-description">Morrow will send this message at the time you choose. You can cancel it from Your day before it sends.</p><label>Message<textarea className="modal-input modal-textarea" value={fields.content||""} onChange={e=>set("content",e.target.value)} placeholder="Write your message..." /></label><label>Send at<input className="modal-input" type="datetime-local" value={fields.sendAt||""} onChange={e=>set("sendAt",e.target.value)}/></label><button className="primary-button" disabled={busy||!fields.content?.trim()||!fields.sendAt} onClick={run}>Schedule message <Clock3 size={15}/></button></>}
      {modal.type==="reminder" && <><p className="modal-description">Choose when Morrow should bring this message back to you.</p><div className="reminder-quoted">{fields.messagePreview}</div><label>Remind me at<input className="modal-input" type="datetime-local" value={fields.remindAt||""} onChange={e=>set("remindAt",e.target.value)}/></label><label>Personal note (optional)<input className="modal-input" value={fields.note||""} onChange={e=>set("note",e.target.value)} placeholder="Why do I need to remember this?"/></label><button className="primary-button" disabled={busy||!fields.remindAt} onClick={run}>Set reminder <Bell size={15}/></button></>}
      {modal.type==="memory" && <><p className="modal-description">Keep a little moment close. Add a note, and optionally a photo, to the shared memories space.</p><label>A little note<textarea className="modal-input modal-textarea" value={fields.caption||""} onChange={e=>set("caption",e.target.value)} placeholder="That afternoon we all laughed until..." /></label><label className="memory-file-picker"><Camera size={16}/><span>{memoryFile?memoryFile.name:"Add a photo or file (optional)"}</span><input type="file" accept="image/*,.pdf,.txt" onChange={e=>setMemoryFile(e.target.files?.[0]||null)}/></label><button className="primary-button" disabled={busy||!fields.caption?.trim()} onClick={run}>Save memory <Heart size={15}/></button></>}
      {modal.type==="settings" && active && <><p className="modal-description">Make this conversation feel a little more like yours.</p>
        {active.isGroup && <><label>Group name<input className="modal-input" value={fields.name??active.name} onChange={e=>set("name",e.target.value)}/></label><label>Group description<input className="modal-input" value={fields.description??active.description} onChange={e=>set("description",e.target.value)} placeholder="What brings everyone together?"/></label></>}
        <label>Conversation color<div className="color-options">{["sage","blue","peach","lavender","mint"].map(c=><button aria-label={c} className={"color-dot color-"+c+( (fields.accent||active.accent)===c?" chosen":"")} onClick={()=>set("accent",c)}/>)}</div></label>
        <label>Message background<select className="modal-input" value={fields.wallpaper??active.wallpaper} onChange={e=>set("wallpaper",e.target.value)}><option value="plain">Plain</option><option value="linen">Soft linen</option><option value="dots">Quiet dots</option></select></label>
        <label>Message expiry<select className="modal-input" value={fields.expirySeconds??active.expirySeconds} onChange={e=>set("expirySeconds",Number(e.target.value))}><option value="0">Never</option><option value="3600">After 1 hour</option><option value="86400">After 1 day</option><option value="604800">After 7 days</option></select></label>
        <div className="setting-checks"><label className="check-label"><input type="checkbox" checked={fields.pinned??active.pinned} onChange={e=>set("pinned",e.target.checked)}/> Keep conversation pinned</label><label className="check-label"><input type="checkbox" checked={fields.muted??active.muted} onChange={e=>set("muted",e.target.checked)}/> Mute notifications</label><label className="check-label"><input type="checkbox" checked={fields.notifications??active.notifications} onChange={e=>set("notifications",e.target.checked)}/> Allow notifications</label></div>
        {active.isGroup && <GroupMemberEditor active={active} onInvite={async username=>submit("invite",{username})} onRemove={async member=>submit("removeMember",{memberId:member.id})}/>}
        {active.isGroup && <button className="leave-group-button" onClick={async()=>{if(window.confirm("Leave this group?")){try{await submit("leave",{});close();}catch(e){toastError(e.message);}}}}><LogOut size={14}/> Leave this group</button>}
        <button className="primary-button" disabled={busy} onClick={run}>Save changes</button>
      </>}
      {modal.type==="forward" && <><p className="modal-description">Choose where this message should go.</p><div className="modal-people">{data.conversations.filter(c=>c.id!==active?.id).map(c=><button className="person-row" key={c.id} onClick={()=>submit("forward",{conversationId:c.id}).then(close).catch(e=>toastError(e.message))}><Avatar name={c.name}/><span className="row-copy"><b>{c.name}</b><small>{c.isGroup?"Group":"Conversation"}</small></span><Forward size={16}/></button>)}</div></>}
      {modal.type==="addContact" && <><p className="modal-description">Find someone by their Morrow username.</p><label>Username<input className="modal-input" autoFocus value={fields.username||""} onChange={e=>set("username",e.target.value.replace(/^@/,""))} placeholder="theirname"/></label><button className="primary-button" disabled={busy||!fields.username?.trim()} onClick={run}>Add to your circle <UserPlus size={15}/></button></>}
    </div>
  </div>;
}

function GroupMemberEditor({ active, onInvite, onRemove }) {
  const [username,setUsername]=useState("");
  const [error,setError]=useState("");
  return <div className="group-member-editor"><b>People in this group</b><div className="member-list">{active.members.map(member=><div className="member-chip" key={member.id}><Avatar name={member.name} size="small"/><span>{member.name}<small>@{member.username} · {member.role}</small></span>{member.role!=="owner"&&<button title="Remove member" onClick={()=>onRemove(member).catch(e=>setError(e.message))}><X size={14}/></button>}</div>)}</div><div className="invite-row"><input value={username} onChange={e=>setUsername(e.target.value)} placeholder="username to invite"/><button onClick={()=>onInvite(username).then(()=>setUsername("")).catch(e=>setError(e.message))}><UserPlus size={15}/></button></div>{error&&<small className="form-error">{error}</small>}</div>;
}

function SharedPage({ data, activeConversationId, onSelectSpace, onTask, onCreateTask, onCreateEvent, onCreateMemory, onCreateGroup, onOpenConversation }) {
  const [task,setTask]=useState("");
  const groups=data.conversations.filter(c=>c.isGroup);
  const [selectedGroupId,setSelectedGroupId]=useState(activeConversationId||groups[0]?.id||"");
  useEffect(()=>{
    if(groups.some(c=>c.id===activeConversationId)) setSelectedGroupId(activeConversationId);
    else if(!groups.some(c=>c.id===selectedGroupId)) setSelectedGroupId(groups[0]?.id||"");
  },[activeConversationId,data.conversations.length]);
  const selectedGroup=groups.find(c=>c.id===selectedGroupId);
  const sharedMedia=data.conversations.filter(c=>c.id===selectedGroupId).flatMap(c=>(c.messages||[]).filter(m=>m.attachment).map(m=>({...m,conversationName:c.name})));
  const sharedLinks=data.conversations.filter(c=>c.id===selectedGroupId).flatMap(c=>(c.messages||[]).filter(m=>/https?:\/\//.test(m.content||"")).map(m=>({...m,conversationName:c.name})));
  const [filter,setFilter]=useState("all");
  const tasks=data.tasks.filter(t=>t.conversation_id===selectedGroupId).filter(t=>filter==="all"|| (filter==="open"?!t.done:t.done));
  const events=data.events.filter(e=>e.conversationId===selectedGroupId);
  const memories=data.memories.filter(m=>m.conversationId===selectedGroupId);
  return <div className="page-scroll"><PageHeader eyebrow="LITTLE THINGS, TOGETHER" title="Shared spaces" detail="Plans, lists, and small memories that belong to your circle." action={()=>onCreateEvent(selectedGroupId)}/>
    <div className="space-selector-row"><label>Space<select className="modal-input" value={selectedGroupId} onChange={e=>{setSelectedGroupId(e.target.value);onSelectSpace(e.target.value);}}>{groups.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><span>{selectedGroup?selectedGroup.members.length+" people": "Create a group to get started"}</span></div>
    {!selectedGroup && <div className="surface-card space-empty-card"><EmptyState icon={Users} title="Bring your people together" detail="Create a group to share plans, lists, photos, and memories." action="Create a group" onAction={onCreateGroup}/></div>}
    <div className="shared-grid" style={!selectedGroup?{opacity:.42,pointerEvents:"none"}:undefined}>
      <section className="surface-card"><div className="card-title-row"><div><span className="eyebrow">THE LITTLE TO-DO LIST</span><h2>Things to remember</h2></div><ListChecks size={19}/></div>
        <form className="inline-add" onSubmit={e=>{e.preventDefault();onCreateTask(task,selectedGroupId).then(()=>setTask(""));}}><input value={task} onChange={e=>setTask(e.target.value)} placeholder="Add something to the list..."/><button disabled={!task.trim()}><Plus size={17}/></button></form>
        <div className="task-filters">{["all","open","done"].map(f=><button key={f} className={filter===f?"active":""} onClick={()=>setFilter(f)}>{f==="all"?"Everything":f==="open"?"To do":"Done"}</button>)}</div>
        {tasks.length?tasks.map(t=><div className={"task-row"+(t.done?" completed":"")} key={t.id}><button className="task-check" onClick={()=>onTask(t.id,!t.done)}>{t.done&&<Check size={13}/>}</button><span>{t.title}<small>{t.creator}</small></span></div>):<div className="small-empty">Nothing here yet. A clear list is a nice place to start.</div>}
      </section>
      <section className="surface-card"><div className="card-title-row"><div><span className="eyebrow">MAKE A PLAN</span><h2>Coming together</h2></div><CalendarDays size={19}/></div>
        {events.length?events.map(event=><div className="event-list-card" key={event.id}><div className="event-date"><b>{new Date(event.startsAt).getDate()}</b><small>{new Date(event.startsAt).toLocaleDateString([],{month:"short"})}</small></div><div className="event-list-copy"><b>{event.title}</b><small>{fmtTime(event.startsAt)} · {event.location||"Location to be decided"}</small><div className="event-rsvp"><button className={event.myResponse==="yes"?"selected":""} onClick={()=>onTask("event:"+event.id,"yes")}>Going</button><button className={event.myResponse==="maybe"?"selected":""} onClick={()=>onTask("event:"+event.id,"maybe")}>Maybe</button><button className={event.myResponse==="no"?"selected":""} onClick={()=>onTask("event:"+event.id,"no")}>Can't</button></div></div></div>):<div className="small-empty">No plans on the calendar yet.</div>}
      </section>
      <section className="surface-card memories-card"><div className="card-title-row"><div><span className="eyebrow">KEEP THE GOOD BITS</span><h2>Shared memories</h2></div><Heart size={19}/></div>
        {memories.length?memories.map(memory=><div className="memory-card-row" key={memory.id}>{memory.attachment?.mime?.startsWith("image/")?<a href={memory.attachment.url} target="_blank" rel="noreferrer" className="memory-thumb"><img src={memory.attachment.url} alt={memory.attachment.name}/></a>:<span className="memory-icon"><Heart size={16}/></span>}<span><b>{memory.caption}</b><small>{memory.creator} · {fmtDay(memory.createdAt)}</small></span></div>):<div className="small-empty">A place for little moments worth keeping.</div>}
        <button className="text-button" onClick={()=>onCreateMemory(selectedGroupId)} disabled={!selectedGroupId}><Plus size={15}/> Save a memory</button>
      </section>
      <section className="surface-card"><div className="card-title-row"><div><span className="eyebrow">YOUR CONVERSATIONS</span><h2>Spaces to visit</h2></div><Users size={19}/></div>
        {groups.map(c=><button className={"space-conversation"+(selectedGroupId===c.id?" selected":"")} key={c.id} onClick={()=>{setSelectedGroupId(c.id);onSelectSpace(c.id);}}><Avatar name={c.name} color={c.accent}/><span><b>{c.name}</b><small>{c.members.length} members</small></span><Check size={16}/></button>)}
        <button className="text-button" onClick={()=>selectedGroupId&&onOpenConversation(selectedGroupId)} disabled={!selectedGroupId}><MessageCircle size={15}/> Open selected group chat</button>
        <button className="text-button" onClick={onCreateGroup}><Plus size={15}/> Start a group</button>
      </section>
      <section className="surface-card"><div className="card-title-row"><div><span className="eyebrow">SHARED WITH YOU</span><h2>Photos & files</h2></div><Image size={19}/></div>
        {sharedMedia.length? <div className="media-gallery">{sharedMedia.slice(0,12).map(m=><a key={m.id} href={m.attachment.url} target="_blank" rel="noreferrer" className="media-gallery-item">{m.attachment.mime.startsWith("image/")?<img src={m.attachment.url} alt={m.attachment.name}/>:<span><FileText size={20}/>{m.attachment.name}</span>}<small>{m.conversationName}</small></a>)}</div> : <div className="small-empty">Photos and files shared in your conversations will collect here.</div>}
      </section>
      <section className="surface-card"><div className="card-title-row"><div><span className="eyebrow">LINKS YOU HAVE SHARED</span><h2>Useful little things</h2></div><Link2 size={19}/></div>
        {sharedLinks.length?sharedLinks.slice(0,12).map(m=><a key={m.id} href={(m.content.match(/https?:\/\/[^\s]+/)||[])[0]} target="_blank" rel="noreferrer" className="shared-link-row"><span><b>{m.content}</b><small>{m.conversationName} · {m.sender}</small></span><ArrowUpRight size={15}/></a>):<div className="small-empty">Links shared in chat will be easy to find here.</div>}
      </section>
    </div>
  </div>;
}

function PeoplePage({ data, onOpen, onNewContact }) {
  const [query,setQuery]=useState("");
  const people=(data.people||data.contacts||[]).filter(person=>(person.name+" "+person.username).toLowerCase().includes(query.trim().toLowerCase()));
  return <div className="page-scroll"><PageHeader eyebrow="THE MORROW DIRECTORY" title="People" detail="Everyone with a Morrow account, in one place." action={onNewContact}/>
    <label className="search-field people-search"><Search size={17}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Find someone by name or username"/></label>
    <div className="section-heading"><span>Registered people</span><span className="soft-count">{people.length} people</span></div><div className="people-grid">{people.map(person=><div className="person-card" key={person.id}><Avatar name={person.name} online={person.online} avatarUrl={person.avatarUrl}/><b>{person.name}</b><small>@{person.username}</small><p>{person.status||"Around today"}</p><button className="secondary-button" onClick={()=>onOpen(person.id)}>Message</button></div>)}</div>
    {!people.length&&<div className="small-empty">No matching people found.</div>}
  </div>;
}

function SettingsPage({ user, onSaveProfile, onLogout, browserNotifications, setBrowserNotifications, pushEnabled, onEnablePush, sessions=[], onRevokeSession, onExport, onBackup, onUploadAvatar, onRemoveAvatar, canInstall, onInstall, onGenerateRecoveryCode, toastError, theme, onThemeChange }) {
  const [name,setName]=useState(user.name);
  const [status,setStatus]=useState(user.status||"Around today");
  const [bio,setBio]=useState(user.bio||"");
  const [saved,setSaved]=useState(false);
  const [recoveryCode,setRecoveryCode]=useState("");
  const [recoveryExpires,setRecoveryExpires]=useState(null);
  const [recoveryBusy,setRecoveryBusy]=useState(false);
  async function save(){await onSaveProfile({name,status,bio});setSaved(true);setTimeout(()=>setSaved(false),1800);}
  return <div className="page-scroll settings-page"><PageHeader eyebrow="MAKE YOURSELF AT HOME" title="Your space" detail="A few small things to make Morrow feel like yours."/>
    <section className="profile-card profile-card-rich"><Avatar name={user.name} size="large" avatarUrl={user.avatarUrl}/><div><b>{user.name}</b><span>@{user.username} · Your personal space</span><div className="avatar-actions"><label className="avatar-upload">Change profile photo<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>{const file=e.target.files?.[0];if(file)onUploadAvatar(file);e.target.value="";}}/></label>{user.avatarUrl&&<button className="text-button avatar-remove" onClick={onRemoveAvatar}>Remove photo</button>}</div></div><span className="profile-presence">● Here today</span></section>
    <IdentityCard user={user} toastError={toastError}/>

    <section className="settings-group"><h3>Appearance</h3><div className="surface-card settings-surface appearance-surface"><div className="appearance-intro"><div><b>Make Morrow feel like yours</b><span>Choose a visual atmosphere. Your choice stays on this device.</span></div><Palette size={19}/></div><ThemePicker theme={theme} onChange={onThemeChange}/></div></section>

    <section className="settings-group"><h3>Devices & sessions</h3><div className="surface-card settings-surface">
      <p className="settings-supporting">See where your account is signed in. Revoke a session you no longer recognize.</p>
      {sessions.map((session,index)=><div className="session-row" key={session.id}><div className="session-icon"><ShieldCheck size={17}/></div><div><b>{session.userAgent}</b><small>{session.current?"This device · ":""}Last active {new Date(session.lastSeenAt||session.createdAt).toLocaleString()}</small></div>{session.current?<span className="setting-status">Current</span>:<button className="quiet-icon-button" title="Revoke session" onClick={()=>onRevokeSession(session.id)}><X size={15}/></button>}</div>)}
      {!sessions.length&&<div className="today-empty">No active sessions found.</div>}
    </div></section>
    <section className="settings-group"><h3>Your profile</h3><div className="surface-card settings-surface">
      <label>Display name<input className="modal-input" value={name} onChange={e=>setName(e.target.value)}/></label>
      <label>Your status<input className="modal-input" value={status} onChange={e=>setStatus(e.target.value)} maxLength={60} placeholder="Around today"/></label>
      <label>A little about you<textarea className="modal-input modal-textarea" value={bio} onChange={e=>setBio(e.target.value)} maxLength={160} placeholder="A sentence or two..."/></label>
      <button className="primary-button" onClick={save}>{saved?"Saved":"Save profile"} <Check size={15}/></button>
    </div></section>
    <section className="settings-group"><h3>Notifications</h3><div className="surface-card settings-surface">
      <div className="setting-row"><Bell size={18}/><div><b>Browser notifications</b><span>In-app alerts while Morrow is open.</span></div><button className={"toggle"+(browserNotifications?" toggle--on":"")} role="switch" aria-checked={browserNotifications} onClick={setBrowserNotifications}><i/></button></div>
      <div className="setting-row"><ShieldCheck size={18}/><div><b>Background push</b><span>Receive messages and reminders even when Morrow is closed.</span></div><button className={"toggle"+(pushEnabled?" toggle--on":"")} role="switch" aria-checked={pushEnabled} onClick={onEnablePush}><i/></button></div>
      <div className="setting-row"><ShieldCheck size={18}/><div><b>Privacy & sessions</b><span>Your sign-in is protected by a server-side session.</span></div><span className="setting-status">Active</span></div>
    </div></section>
    <section className="settings-group"><h3>Account recovery</h3><div className="surface-card settings-surface">
      <div className="setting-static"><ShieldCheck size={18}/><div><b>One-time recovery code</b><span>Generate a code, store it somewhere private, and use it once if you lose access to your password. Expires after 90 days.</span></div><button className="secondary-button mini-action" disabled={recoveryBusy} onClick={async()=>{setRecoveryBusy(true);try{const result=await onGenerateRecoveryCode();setRecoveryCode(result.code);setRecoveryExpires(result.expiresAt);}catch(e){toastError(e.message);}finally{setRecoveryBusy(false);}}}>{recoveryBusy?"Working…":recoveryCode?"Replace":"Generate"}</button></div>
      {recoveryCode&&<div className="recovery-code-panel"><span className="eyebrow">SAVE THIS CODE NOW</span><code>{recoveryCode}</code><div><small>Expires {new Date(recoveryExpires).toLocaleDateString()}. Generating another code invalidates this one.</small><button className="secondary-button mini-action" onClick={()=>navigator.clipboard?.writeText(recoveryCode).then(()=>toastError("Recovery code copied."))}>Copy code</button></div></div>}
    </div></section>
    <section className="settings-group"><h3>Your data</h3><div className="surface-card settings-surface">
      <div className="setting-static"><FileText size={18}/><div><b>Export my conversations</b><span>Download a readable JSON copy of your Morrow data.</span></div><button className="secondary-button mini-action" onClick={onExport}>Export</button></div>
      {user.isAdmin && <div className="setting-static"><ShieldCheck size={18}/><div><b>Server backup</b><span>Save a consistent SQLite snapshot in the local backups folder.</span></div><button className="secondary-button mini-action" onClick={onBackup}>Create</button></div>}
      <div className="setting-static"><ArrowDownToLine size={18}/><div><b>Install Morrow</b><span>{canInstall?"Add Morrow to your home screen or app launcher.":"Use your browser menu to install or add Morrow to your home screen."}</span></div><button className="secondary-button mini-action" onClick={onInstall}>{canInstall?"Install":"How to"}</button></div>
    </div></section>
    <section className="settings-group"><h3>About this space</h3><div className="surface-card settings-surface"><div className="setting-static"><Leaf size={18}/><div><b>Morrow</b><span>Everyday conversations, with a personal touch.</span></div><span className="setting-status">{APP_VERSION_NAME}</span></div><div className="setting-static"><LockKeyhole size={18}/><div><b>Message storage</b><span>Message text is encrypted at rest on this server. This is not end-to-end encryption.</span></div></div></div></section>
    <button className="logout-button" onClick={onLogout}><LogOut size={17}/> Sign out</button>
  </div>;
}

function App() {
  const [user,setUser]=useState(null);
  const [theme,setTheme]=useState(()=>{const saved=localStorage.getItem("morrow-theme");return THEME_OPTIONS.some(option=>option.id===saved)?saved:"prism";});
  const [releaseInfo,setReleaseInfo]=useState(null);
  const [serviceHealth,setServiceHealth]=useState("checking");
  const [data,setData]=useState(EMPTY_DATA);
  const [loading,setLoading]=useState(true);
  const [view,setView]=useState("chats");
  const [activeId,setActiveId]=useState(null);
  const [mobileChatOpen,setMobileChatOpen]=useState(false);
  const [draft,setDraft]=useState("");
  const [replyTo,setReplyTo]=useState(null);
  const [modal,setModal]=useState(null);
  const [toast,setToast]=useState("");
  const [search,setSearch]=useState("");
  const [globalSearch,setGlobalSearch]=useState(false);
  const [searchResults,setSearchResults]=useState([]);
  const [searchQuery,setSearchQuery]=useState("");
  const [browserNotifications,setBrowserNotifications]=useState(()=>localStorage.getItem("morrow-browser-notifications")==="true");
  const [busy,setBusy]=useState(false);
  const [recording,setRecording]=useState(false);
  const [voiceDraft,setVoiceDraft]=useState(null);
  const [typingByConversation,setTypingByConversation]=useState({});
  const [pushEnabled,setPushEnabled]=useState(false);
  const [isOnline,setIsOnline]=useState(()=>navigator.onLine);
  const [swRegistration,setSwRegistration]=useState(null);
  const [installPrompt,setInstallPrompt]=useState(null);
  const [offlineQueue,setOfflineQueue]=useState(()=>{try{return JSON.parse(localStorage.getItem("morrow-offline-queue")||"[]");}catch{return [];}});
  const [pendingNoticeRefresh,setPendingNoticeRefresh]=useState(0);
  const [socketConnected,setSocketConnected]=useState(false);
  const [drafts,setDrafts]=useState({});
  const [unreadAnchors,setUnreadAnchors]=useState({});
  const dataRef=useRef(data);
  const activeIdRef=useRef(activeId);
  dataRef.current=data;
  activeIdRef.current=activeId;
  const mediaRecorder=useRef(null);
  const audioChunks=useRef([]);
  const socketRef=useRef(null);
  const call=useCallSystem({ socketRef, user, notify: notifyError });

  useEffect(()=>{document.documentElement.dataset.theme=theme;localStorage.setItem("morrow-theme",theme);},[theme]);

  const refresh=useCallback(async()=>{const [result,sessionResult]=await Promise.all([api("/api/bootstrap"),api("/api/sessions")]);result.sessions=sessionResult.sessions||[];setData(result);return result;},[]);
  const active=useMemo(()=>data.conversations.find(c=>c.id===activeId)||null,[data.conversations,activeId]);
  const unreadTotal=data.conversations.reduce((n,c)=>n+(c.unread||0),0);

  useEffect(()=>{
    let alive=true;
    async function checkRelease(){
      try {
        const response=await fetch(UPDATE_MANIFEST_URL,{cache:"no-store",signal:AbortSignal.timeout(7000)});
        if(!response.ok)throw new Error("Update manifest unavailable");
        const manifest=await response.json();
        const latestCode=Number(manifest.versionCode||0);
        const minimumCode=Number(manifest.minimumSupportedVersionCode||0);
        if(alive)setReleaseInfo({
          available:latestCode>APP_VERSION_CODE,
          required:APP_VERSION_CODE<minimumCode,
          versionCode:latestCode,
          versionName:String(manifest.versionName||""),
          apkUrl:String(manifest.apkUrl||""),
          status:manifest.status==="degraded"?"degraded":"operational",
          message:String(manifest.message||"")
        });
      } catch {}
    }
    async function checkService(){
      try {
        const response=await fetch(apiUrl("/health"),{cache:"no-store",signal:AbortSignal.timeout(7000)});
        if(!response.ok)throw new Error("Service health check failed");
        const result=await response.json();
        if(alive)setServiceHealth(result.ok?"healthy":"degraded");
      } catch { if(alive)setServiceHealth("degraded"); }
    }
    const check=()=>{checkRelease();checkService();};
    check();
    const timer=setInterval(check,120000);
    return()=>{alive=false;clearInterval(timer);};
  },[]);

  useEffect(()=>{
    const updateNetwork=()=>setIsOnline(navigator.onLine);
    window.addEventListener("online",updateNetwork);
    window.addEventListener("offline",updateNetwork);
    return()=>{window.removeEventListener("online",updateNetwork);window.removeEventListener("offline",updateNetwork);};
  },[]);

  useEffect(()=>{
    let alive=true;
    registerMorrowWorker().then(async registration=>{
      if(!alive||!registration)return;
      setSwRegistration(registration);
      const subscription=await registration.pushManager.getSubscription();
      setPushEnabled(Boolean(subscription));
    });
    const installHandler=event=>{event.preventDefault();setInstallPrompt(event);};
    window.addEventListener("beforeinstallprompt",installHandler);
    return()=>{alive=false;window.removeEventListener("beforeinstallprompt",installHandler);};
  },[]);

  useEffect(()=>{
    let alive=true;
    api("/api/session").then(async r=>{if(r.user&&alive){setUser(r.user);const b=await refresh();if(alive)setActiveId(b.conversations.find(c=>!c.archived)?.id||null);}}).catch(()=>{}).finally(()=>alive&&setLoading(false));
    return()=>{alive=false;};
  },[]);

  useEffect(()=>{
    if(!user)return;
    const socket=io(API_BASE_URL || undefined,{transports:["websocket","polling"],withCredentials:true});socketRef.current=socket;
    call.attach(socket);
    socket.on("connect",()=>setSocketConnected(true));
    socket.on("disconnect",()=>setSocketConnected(false));
    socket.on("typing:update",payload=>{
      setTypingByConversation(previous=>{
        const users={...(previous[payload.conversationId]||{})};
        if(payload.typing)users[payload.userId]=payload.name;
        else delete users[payload.userId];
        return {...previous,[payload.conversationId]:users};
      });
    });
    socket.on("message:new",({conversationId,message})=>{
      const isOpen=activeIdRef.current===conversationId;
      setData(current=>({...current,conversations:current.conversations.map(c=>c.id===conversationId?{...c,messages:c.messages.some(m=>m.id===message.id)?c.messages:[...c.messages,message],lastMessage:message,unread:isOpen?0:(message.senderId===user.id?c.unread:(c.unread||0)+1)}:c)}));
      if(message.senderId!==user.id){
        const currentConversation=dataRef.current.conversations.find(c=>c.id===conversationId);
        const conversationName=currentConversation?.name||"New message";
        const shouldNotify=currentConversation?.notifications!==false && !currentConversation?.muted && !isOpen;
        if(shouldNotify)setToast("A new message in "+conversationName);
        if(isOpen)api("/api/conversations/"+conversationId+"/read",{method:"POST"}).catch(()=>{});
        if(shouldNotify&&browserNotifications&&document.hidden&&"Notification"in window&&Notification.permission==="granted")new Notification(conversationName,{body:message.content||"Shared something with you."});
      }
    });
    const refreshOn=["message:updated","reaction:updated","poll:updated","conversation:updated","conversation:removed","conversation:read","event:updated","space:updated","memory:updated","presence:update"];
    refreshOn.forEach(event=>socket.on(event,(payload)=>{
      if(event==="presence:update") {
        setData(current=>({...current,
          people:(current.people||[]).map(p=>p.id===payload.userId?{...p,online:payload.online}:p),
          contacts:current.contacts.map(p=>p.id===payload.userId?{...p,online:payload.online}:p),
          conversations:current.conversations.map(c=>({...c,members:c.members.map(m=>m.id===payload.userId?{...m,online:payload.online}:m)}))
        }));
      } else refresh().catch(()=>{});
    }));
    socket.on("conversation:invited",({conversationId})=>{socket.emit("conversation:join",conversationId);refresh().catch(()=>{});});
    socket.on("reminder:due",payload=>{setToast(payload.note||payload.content||"A message reminder is ready.");refresh().catch(()=>{});});
    socket.on("announcement:new",payload=>{setToast("New group announcement: "+payload.title);refresh().catch(()=>{});});
    socket.on("scheduled:sent",()=>{setToast("A scheduled message was sent.");refresh().catch(()=>{});});
    socket.on("notes:updated",()=>refresh().catch(()=>{}));
    socket.on("board:updated",()=>setPendingNoticeRefresh(value=>value+1));
    socket.on("connect_error",()=>{});
    return()=>{socket.disconnect();socketRef.current=null;};
  },[user,browserNotifications,refresh]);

  useEffect(()=>{localStorage.setItem("morrow-browser-notifications",String(browserNotifications));},[browserNotifications]);
  useEffect(()=>{localStorage.setItem("morrow-offline-queue",JSON.stringify(offlineQueue));},[offlineQueue]);
  useEffect(()=>{
    if(!user||!offlineQueue.length)return;
    const flush=async()=>{
      for(const item of [...offlineQueue]) {
        try {
          await api("/api/messages",{method:"POST",body:JSON.stringify(item)});
          setOfflineQueue(current=>current.filter(entry=>entry.id!==item.id));
          setToast("An offline message was sent.");
        } catch { break; }
      }
      refresh().catch(()=>{});
    };
    window.addEventListener("online",flush);
    if(navigator.onLine)flush();
    return()=>window.removeEventListener("online",flush);
  },[user,offlineQueue.length,refresh]);
  useEffect(()=>{if(!toast)return;const t=setTimeout(()=>setToast(""),3500);return()=>clearTimeout(t);},[toast]);

  async function authed(nextUser){setUser(nextUser);const b=await refresh();setActiveId(b.conversations.find(c=>!c.archived)?.id||null);}
  function notifyError(message){setToast(message);}
  async function openConversation(id){
    const current=dataRef.current.conversations.find(c=>c.id===id);
    setUnreadAnchors(previous=>{const next={...previous};if(current?.unread>0)next[id]=current.lastReadAt||0;else delete next[id];return next;});
    setDraft(drafts[id]||"");setActiveId(id);setView("chats");setMobileChatOpen(true);setReplyTo(null);
    socketRef.current?.emit("conversation:join",id);
    try{await api("/api/conversations/"+id+"/read",{method:"POST"});await refresh();}catch{}
  }
  async function openPerson(personId){const c=data.conversations.find(x=>x.type==="direct"&&x.members.some(m=>m.id===personId));if(c)return openConversation(c.id);const r=await api("/api/conversations",{method:"POST",body:JSON.stringify({type:"direct",memberIds:[personId]})});await refresh();setActiveId(r.conversation.id);setView("chats");setMobileChatOpen(true);socketRef.current?.emit("conversation:join",r.conversation.id);}
  async function addContact(username){const r=await api("/api/contacts",{method:"POST",body:JSON.stringify({username})});await refresh();await openConversation(r.conversationId);}
  function changeDraft(value){setDraft(value);if(activeId)setDrafts(current=>({...current,[activeId]:value}));}
  async function sendMessage(){if(!draft.trim()||!active)return;setBusy(true);const payload={conversationId:active.id,content:draft.trim(),replyToId:replyTo?.id||null};try{await api("/api/messages",{method:"POST",body:JSON.stringify(payload)});setDraft("");setDrafts(current=>({...current,[active.id]:""}));setReplyTo(null);await refresh();}catch(e){if(!navigator.onLine||e instanceof TypeError){const queued={...payload,id:Date.now()};setOfflineQueue(current=>[...current,queued]);setDraft("");setDrafts(current=>({...current,[active.id]:""}));setReplyTo(null);notifyError("Connection unavailable. Your message is saved and will retry automatically.");}else notifyError(e.message);}finally{setBusy(false);}}
  async function uploadFile(file){if(!file||!active)return false;if(file.size>9*1024*1024){notifyError("Files need to be smaller than 9 MB.");return false;}try{const encoded=await dataUrl(file);await api("/api/attachments",{method:"POST",body:JSON.stringify({conversationId:active.id,filename:file.name,mime:file.type||"application/octet-stream",data:encoded})});await refresh();return true;}catch(e){notifyError(e.message);return false;}}
  async function sendVoiceDraft(){if(!voiceDraft)return;const current=voiceDraft;const sent=await uploadFile(current.file);if(sent){URL.revokeObjectURL(current.url);setVoiceDraft(null);}}
  function discardVoiceDraft(){if(voiceDraft?.url)URL.revokeObjectURL(voiceDraft.url);setVoiceDraft(null);}
  async function voiceAction(){
    if(recording){mediaRecorder.current?.stop();setRecording(false);return;}
    if(!navigator.mediaDevices?.getUserMedia){notifyError("Voice recording needs a secure browser connection (HTTPS).");return;}
    try{const stream=await navigator.mediaDevices.getUserMedia({audio:true});const recorder=new MediaRecorder(stream);audioChunks.current=[];recorder.ondataavailable=e=>{if(e.data.size)audioChunks.current.push(e.data);};recorder.onstop=()=>{const blob=new Blob(audioChunks.current,{type:recorder.mimeType||"audio/webm"});stream.getTracks().forEach(t=>t.stop());const file=new File([blob],"voice-message.webm",{type:blob.type});const url=URL.createObjectURL(blob);setVoiceDraft(current=>{if(current?.url)URL.revokeObjectURL(current.url);return {file,url};});};mediaRecorder.current=recorder;recorder.start();setRecording(true);}catch(e){notifyError("Microphone access was not available. Use HTTPS and allow microphone access.");}
  }
  async function bulkDelete(messages){
    if(!messages.length)return;
    if(!window.confirm("Delete "+messages.length+" selected message"+(messages.length===1?"":"s")+"?"))return;
    try{await Promise.all(messages.map(message=>api("/api/messages/"+message.id,{method:"DELETE"})));await refresh();}
    catch(e){notifyError(e.message);}
  }
  async function messageAction(action,message,extra){
    try{
      if(action==="edit"){const value=window.prompt("Edit your message",message.content);if(value===null)return;await api("/api/messages/"+message.id,{method:"PATCH",body:JSON.stringify({content:value})});}
      if(action==="delete"){if(!window.confirm("Delete this message for everyone in the conversation?"))return;await api("/api/messages/"+message.id,{method:"DELETE"});}
      if(action==="save"){if(message.bookmarked)await api("/api/bookmarks/"+message.id,{method:"DELETE"});else await api("/api/bookmarks",{method:"POST",body:JSON.stringify({messageId:message.id})});}
      if(action==="react"){const mine=message.reactions.find(r=>r.emoji===extra&&r.mine);if(mine)await api("/api/messages/"+message.id+"/reactions/"+encodeURIComponent(extra),{method:"DELETE"});else await api("/api/messages/"+message.id+"/reactions",{method:"POST",body:JSON.stringify({emoji:extra})});}
      if(action==="forward"){setModal({type:"forward",message});return;}
      if(action==="remind"){setModal({type:"reminder",initial:{messageId:message.id,messagePreview:message.content,remindAt:new Date(Date.now()+3600000-Date.now()%60000).toISOString().slice(0,16),note:""}});return;}
      if(action==="pin"){await api("/api/messages/"+message.id+"/pin",{method:message.pinned?"DELETE":"POST"});await refresh();return;}
      await refresh();
    }catch(e){notifyError(e.message);}
  }
  async function submitModal(type,fields,selected){
    if(type==="newChat"){await openPerson(fields.personId);return;}
    if(type==="group"){const r=await api("/api/conversations",{method:"POST",body:JSON.stringify({type:"group",name:fields.name,memberIds:selected})});await refresh();setActiveId(r.conversation.id);setView("chats");setMobileChatOpen(true);socketRef.current?.emit("conversation:join",r.conversation.id);return;}
    if(type==="poll"){await api("/api/conversations/"+active.id+"/polls",{method:"POST",body:JSON.stringify({...fields,options:fields.options.filter(x=>x.trim())})});await refresh();return;}
    if(type==="schedule"){await api("/api/scheduled",{method:"POST",body:JSON.stringify({conversationId:active.id,content:fields.content,sendAt:new Date(fields.sendAt).getTime()})});setDraft("");setDrafts(current=>({...current,[active.id]:""}));await refresh();setToast("Message scheduled.");return;}
    if(type==="reminder"){await api("/api/reminders",{method:"POST",body:JSON.stringify({messageId:fields.messageId,remindAt:new Date(fields.remindAt).getTime(),note:fields.note})});await refresh();setToast("Reminder saved.");return;}
    if(type==="event"){await api("/api/conversations/"+active.id+"/events",{method:"POST",body:JSON.stringify({...fields,startsAt:new Date(fields.startsAt).toISOString()})});await refresh();return;}
    if(type==="memory"){await api("/api/conversations/"+active.id+"/memories",{method:"POST",body:JSON.stringify(fields)});await refresh();return;}
    if(type==="settings"){await api("/api/conversations/"+active.id+"/settings",{method:"PATCH",body:JSON.stringify(fields)});await refresh();return;}
    if(type==="forward"){await api("/api/messages/"+modal.message.id+"/forward",{method:"POST",body:JSON.stringify(fields)});await refresh();return;}
    if(type==="addContact"){await addContact(fields.username);return;}
    if(type==="invite"){await api("/api/conversations/"+active.id+"/members",{method:"POST",body:JSON.stringify(fields)});await refresh();return;}
    if(type==="removeMember"){await api("/api/conversations/"+active.id+"/members?userId="+encodeURIComponent(fields.memberId),{method:"DELETE"});await refresh();return;}
    if(type==="leave"){await api("/api/conversations/"+active.id+"/leave",{method:"POST"});const b=await refresh();setActiveId(b.conversations.find(c=>!c.archived)?.id||null);setView("chats");setMobileChatOpen(false);return;}
  }
  async function updateThread(conversation,key,value){try{await api("/api/conversations/"+conversation.id+"/settings",{method:"PATCH",body:JSON.stringify({[key]:value})});await refresh();}catch(e){notifyError(e.message);}}
  async function vote(pollId,optionIds){try{await api("/api/polls/"+pollId+"/vote",{method:"POST",body:JSON.stringify({optionIds})});await refresh();}catch(e){notifyError(e.message);}}
  async function createTask(title,conversationId=active?.id){if(!conversationId)throw new Error("Choose a group first.");await api("/api/conversations/"+conversationId+"/tasks",{method:"POST",body:JSON.stringify({title})});await refresh();}
  async function taskAction(idOrEvent,value){
    if(String(idOrEvent).startsWith("event:")){const eventId=String(idOrEvent).slice(6);await api("/api/events/"+eventId+"/response",{method:"POST",body:JSON.stringify({response:value})});}
    else await api("/api/tasks/"+idOrEvent,{method:"PATCH",body:JSON.stringify({done:value})});
    await refresh();
  }
  async function profileSave(profile){const r=await api("/api/profile",{method:"PATCH",body:JSON.stringify(profile)});setUser(r.user);await refresh();}
  async function createDailyNote(content){if(!content.trim())await api("/api/notes",{method:"DELETE"});else await api("/api/notes",{method:"POST",body:JSON.stringify({content})});await refresh();}
  async function cancelScheduled(id){await api("/api/scheduled/"+id,{method:"DELETE"});await refresh();}
  async function cancelReminder(id){await api("/api/reminders/"+id,{method:"DELETE"});await refresh();}
  async function exportData(){window.location.href=apiUrl("/api/export");}
  async function createBackup(){try{const result=await api("/api/admin/backup",{method:"POST"});window.location.href=apiUrl(result.path);setToast("A database backup was created.");}catch(e){notifyError(e.message);}}
  async function revokeSession(id){try{await api("/api/sessions/"+id,{method:"DELETE"});await refresh();}catch(e){notifyError(e.message);}}
  async function generateRecoveryCode(){return api("/api/account/recovery-code",{method:"POST"});}
  async function removeAvatar(){try{const result=await api("/api/profile/avatar",{method:"DELETE"});setUser(result.user);await refresh();}catch(e){notifyError(e.message);}}
  async function uploadAvatar(file){if(!file)return;if(file.size>5*1024*1024){notifyError("Profile photos must be smaller than 5 MB.");return;}try{const encoded=await dataUrl(file);const result=await api("/api/profile/avatar",{method:"POST",body:JSON.stringify({mime:file.type,data:encoded})});setUser(result.user);await refresh();}catch(e){notifyError(e.message);}}
  async function enablePush(){
    try{
      if(pushEnabled){
        const subscription=await swRegistration?.pushManager.getSubscription();
        if(subscription){await api("/api/push/subscribe",{method:"DELETE",body:JSON.stringify({endpoint:subscription.endpoint})});await subscription.unsubscribe();}
        setPushEnabled(false);setToast("Background notifications paused.");return;
      }
      if(!swRegistration)throw new Error("Install or reload Morrow to initialize background notifications.");
      if(!("PushManager"in window)||!("Notification"in window))throw new Error("This browser does not support background push.");
      const permission=Notification.permission==="granted"?"granted":await Notification.requestPermission();
      if(permission!=="granted")throw new Error("Notification permission was not granted.");
      const key=await api("/api/push/vapid");
      const subscription=await swRegistration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:decodeVapidKey(key.publicKey)});
      await api("/api/push/subscribe",{method:"POST",body:JSON.stringify(subscription.toJSON())});
      setPushEnabled(true);setBrowserNotifications(true);setToast("Background notifications enabled.");
    }catch(e){notifyError(e.message);}
  }
  async function installMorrow(){if(!installPrompt){notifyError(/iphone|ipad|ipod/i.test(navigator.userAgent)?"In Safari, use Share, then Add to Home Screen.":"Use your browser menu and choose Install Morrow or Add to Home Screen.");return;}installPrompt.prompt();await installPrompt.userChoice;setInstallPrompt(null);}
  async function addAvailability(eventId,slots){await api("/api/events/"+eventId+"/availability",{method:"POST",body:JSON.stringify({slots})});await refresh();}
  async function voteAvailability(slotId,response){await api("/api/availability/"+slotId+"/vote",{method:"POST",body:JSON.stringify({response})});await refresh();}
  async function logout(){await api("/api/auth/logout",{method:"POST"});setUser(null);setData(EMPTY_DATA);setActiveId(null);setMobileChatOpen(false);}
  async function toggleNotifications(){
    if(browserNotifications){setBrowserNotifications(false);return;}
    if(!("Notification"in window)){notifyError("This browser does not support notifications.");return;}
    const permission=Notification.permission==="granted"?"granted":await Notification.requestPermission();
    setBrowserNotifications(permission==="granted");
    if(permission!=="granted")notifyError("Browser notifications were not enabled.");
  }
  async function runSearch(q){setSearchQuery(q);if(q.trim().length<2){setSearchResults([]);return;}try{const r=await api("/api/search?q="+encodeURIComponent(q));setSearchResults(r.messages);}catch(e){notifyError(e.message);}}
  const filtered=useMemo(()=>data.conversations.filter(c=>view==="archive"?c.archived:!c.archived&& (view==="groups"?c.isGroup:true)).filter(c=>(c.name+" "+previewText(c.lastMessage)).toLowerCase().includes(search.toLowerCase())).sort((a,b)=>Number(b.pinned)-Number(a.pinned)||(b.lastMessage?.createdAt||0)-(a.lastMessage?.createdAt||0)),[data.conversations,view,search]);

  if(window.location.pathname.startsWith("/p/")) return <PublicProfilePage username={decodeURIComponent(window.location.pathname.slice(3).split("/")[0])}/>;
  if(loading)return <div className="loading-screen"><span className="brand-mark"><Leaf size={21}/></span><b>morrow.</b><small>Finding your space...</small></div>;
  if(!user)return <AuthScreen onAuthed={authed} theme={theme} onThemeChange={setTheme}/>;

  const inboxView=["chats","groups","archive"].includes(view);
  const nav=()=><>
    <NavItem active={["chats","archive"].includes(view)} icon={MessageCircle} label="Chats" count={unreadTotal} onClick={()=>{setView("chats");setMobileChatOpen(false);}}/>
    <NavItem active={view==="people"} icon={Users} label="People" onClick={()=>{setView("people");setMobileChatOpen(false);}}/>
    <NavItem active={view==="settings"} icon={UserRound} label="You" onClick={()=>{setView("settings");setMobileChatOpen(false);}}/>
  </>;

  return <div className={"app-shell"+(mobileChatOpen?" app-shell--chat-open":"")}>
    {(serviceHealth==="degraded"||releaseInfo?.status==="degraded"||releaseInfo?.available||releaseInfo?.required)&&<section className={"system-notice"+(releaseInfo?.required?" system-notice--required":"")} role="status">
      <div className="system-notice-copy">
        <b>{releaseInfo?.required?"Update required":serviceHealth==="degraded"?"Morrow service is unavailable":releaseInfo?.status==="degraded"?"Morrow is operating in degraded mode":"A Morrow update is available"}</b>
        <span>{releaseInfo?.required?"This app version is no longer supported. Install the latest build to continue reliably.":serviceHealth==="degraded"?"The server health check failed. Messaging and account features may be temporarily unavailable.":releaseInfo?.status==="degraded"?(releaseInfo.message||"Some features may be unreliable. Check for an app update."):"Version "+(releaseInfo?.versionName||"new")+" is ready to install."}</span>
      </div>
      {(releaseInfo?.available||releaseInfo?.required)&&releaseInfo?.apkUrl&&<a className="system-notice-action" href={releaseInfo.apkUrl} target="_blank" rel="noreferrer">{releaseInfo.required?"Update now":"Get update"} <ArrowUpRight size={14}/></a>}
    </section>}
    <header className="mobile-topbar app-topbar"><div className="brand-lockup"><span className="brand-mark"><Leaf size={18}/></span><span className="brand-name">morrow<span>.</span></span><span className="topbar-context">{view==="chats"?"Your conversations":view==="people"?"Your circle":view==="settings"?"Personal space":view==="today"?"A little ahead":"Shared spaces"}</span></div><div className="mobile-top-actions">{(!isOnline||offlineQueue.length>0)&&<span className="connection-pill">{!isOnline?"Offline":offlineQueue.length+" queued"}</span>}<button className="icon-button" aria-label="Search everywhere" onClick={()=>setGlobalSearch(true)}><Search size={18}/></button><button className="icon-button mobile-profile" aria-label="Your profile" onClick={()=>setView("settings")}><Avatar name={user.name} size="small" avatarUrl={user.avatarUrl}/></button></div></header>
    <main className="workspace">
      {inboxView?<><aside className={"inbox-panel"+(mobileChatOpen?" inbox-panel--hidden-mobile":"")}>
        <div className="inbox-heading"><div className="eyebrow">{view==="groups"?"TOGETHER IS BETTER":view==="archive"?"TUCKED AWAY":"A LITTLE CATCH-UP"}</div><div className="inbox-title-row"><h1>{view==="groups"?"Your groups":view==="archive"?"Archive":"Messages"}</h1><div className="inbox-heading-actions">{view!=="groups"&&<button className="icon-button archive-shortcut" title={view==="archive"?"Back to messages":"Archived conversations"} onClick={()=>setView(view==="archive"?"chats":"archive")}>{view==="archive"?<ArrowLeft size={18}/>:<Archive size={18}/>}</button>}<button className="icon-button create-group-shortcut" aria-label="Create group" title="Create group" onClick={()=>setModal({type:"group"})}><Users size={18}/></button><button className="new-button" aria-label={view==="groups"?"Create group":"New conversation"} onClick={()=>setModal({type:view==="groups"?"group":"newChat"})}><Plus size={19}/></button></div></div><p>{view==="groups"?"Good things happen together.":view==="archive"?"A quieter place for older conversations.":"A little space to catch up."}</p></div>
        {view!=="groups"&&<label className="search-field"><Search size={17}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search conversations"/>{search&&<button onClick={()=>setSearch("")}><X size={15}/></button>}</label>}
        {view==="chats"&&<div className="online-section"><div className="section-heading"><span>Around today</span><span className="soft-count">{data.contacts.length} in your circle</span></div><div className="online-strip">{data.contacts.slice(0,8).map(person=><button className="online-person" key={person.id} onClick={()=>openPerson(person.id)}><Avatar name={person.name} size="large" online={person.online}/><span>{person.name.split(" ")[0]}</span></button>)}</div></div>}
        <div className="thread-list">{filtered.length?filtered.map(c=><ThreadRow key={c.id} conversation={c} active={activeId===c.id} onClick={()=>openConversation(c.id)} onAction={(key,value)=>updateThread(c,key,value)}/>):<EmptyState title={view==="groups"?"No groups yet":"Nothing here yet"} detail={view==="groups"?"Bring a few people together.":"Start a conversation with someone in your circle."} action="New conversation" onAction={()=>setModal({type:view==="groups"?"group":"newChat"})}/>}</div>
        <div className="inbox-footnote"><ShieldCheck size={14}/> Your conversations belong to you.</div>
      </aside>
      <div className={"conversation-host"+(mobileChatOpen?" conversation-host--open":"")}>
        <ConversationView conversation={active} user={user} data={data} draft={draft} setDraft={changeDraft} busy={busy} voiceDraft={voiceDraft} onSendVoice={sendVoiceDraft} onDiscardVoice={discardVoiceDraft} typingUsers={active?Object.entries(typingByConversation[active.id]||{}).filter(([id])=>id!==user.id).map(([,name])=>name):[]} connected={socketConnected} onTyping={()=>{if(active?.id)socketRef.current?.emit("typing",active.id);}} unreadAfter={active?unreadAnchors[active.id]:undefined} onBulkDelete={bulkDelete} replyTo={replyTo} setReplyTo={setReplyTo} onSend={sendMessage} onAttach={e=>{const file=e.target.files?.[0];if(file)uploadFile(file);e.target.value="";}} onVoice={voiceAction} onMessageAction={messageAction} onVote={vote} onRemind={message=>setModal({type:"reminder",initial:{messageId:message.id,messagePreview:message.content,remindAt:toLocalInput(Date.now()+3600000),note:""}})} onSchedule={()=>setModal({type:"schedule",initial:{content:draft,sendAt:toLocalInput(Date.now()+3600000)}})} onOpenBoard={()=>{setView("board");setMobileChatOpen(false);}} onCall={(video)=>call.start(active,video)} onOpenSettings={()=>setModal({type:"settings",initial:active?{name:active.name,description:active.description,accent:active.accent,wallpaper:active.wallpaper,expirySeconds:active.expirySeconds,pinned:active.pinned,muted:active.muted,notifications:active.notifications}:{}})} onOpenShared={()=>{setView("shared");setMobileChatOpen(false);}} onOpenPoll={()=>setModal({type:"poll",initial:{options:["",""]}})} onOpenEvent={()=>setModal({type:"event"})} onBack={()=>setMobileChatOpen(false)}/>
      </div></>:null}
      {view==="people"&&<PeoplePage data={data} onOpen={openPerson} onNewContact={()=>setModal({type:"addContact"})}/>}
      {view==="settings"&&<SettingsPage user={user} theme={theme} onThemeChange={setTheme} onSaveProfile={profileSave} onLogout={logout} browserNotifications={browserNotifications} setBrowserNotifications={toggleNotifications} pushEnabled={pushEnabled} onEnablePush={enablePush} sessions={data.sessions||[]} onRevokeSession={revokeSession} onExport={exportData} onBackup={createBackup} onUploadAvatar={uploadAvatar} onRemoveAvatar={removeAvatar} canInstall={Boolean(installPrompt)} onInstall={installMorrow} onGenerateRecoveryCode={generateRecoveryCode} toastError={notifyError}/>}
      {view==="today"&&<TodayPage data={{...data,user}} onCreateNote={createDailyNote} onCancelScheduled={cancelScheduled} onCancelReminder={cancelReminder} onOpenConversation={openConversation} onExport={exportData} onBackup={createBackup} onOpenSaved={()=>setView("saved")} onOpenSettings={()=>setView("settings")} toastError={notifyError}/>}
      {view==="board"&&<NoticeboardPage key={active?.id+":"+pendingNoticeRefresh} conversation={active} user={user} onBack={()=>{setView("chats");setMobileChatOpen(true);}} onOpenConversation={openConversation} toastError={notifyError}/ >}
      {view==="shared"&&<SharedPage data={data} activeConversationId={activeId} onSelectSpace={setActiveId} onTask={taskAction} onCreateTask={createTask} onCreateGroup={()=>setModal({type:"group"})} onCreateEvent={(groupId)=>{if(groupId){setActiveId(groupId);setModal({type:"event"});}else notifyError("Create a group first to plan something together.");}} onCreateMemory={(groupId)=>{if(groupId){setActiveId(groupId);setModal({type:"memory"});}else notifyError("Create a group first to save shared memories.");}} onOpenConversation={id=>openConversation(id)}/>}
      {view==="saved"&&<div className="page-scroll"><PageHeader eyebrow="KEEP IT CLOSE" title="Saved messages" detail="Little things you wanted to find again."/><div className="saved-list">{data.saved.length?data.saved.map(m=><div className="saved-card" key={m.id}><span className="saved-ribbon"><Bookmark size={15}/></span><div><b>{m.sender}</b><p>{m.content}</p><small>{data.conversations.find(c=>c.id===m.conversationId)?.name||"Conversation"} · {fmtDay(m.createdAt)}</small></div><button className="icon-button" onClick={()=>openConversation(m.conversationId)} title="Open conversation"><ArrowUpRight size={17}/></button></div>):<EmptyState icon={Bookmark} title="Nothing saved yet" detail="Save a message from its menu and it will find a home here."/ >}</div></div>}
      {view==="memories"&&<div className="page-scroll"><PageHeader eyebrow="KEEP THE GOOD BITS" title="Memories" detail="Little moments worth keeping."/><div className="memory-grid">{data.memories.length?data.memories.map(m=><div className="memory-tile" key={m.id}>{m.attachment?.mime?.startsWith("image/")?<img className="memory-tile-image" src={m.attachment.url} alt={m.attachment.name}/>:<span><Heart size={18}/></span>}<p>{m.caption}</p><small>{m.creator} · {fmtDay(m.createdAt)}</small><button className="text-button" onClick={()=>openConversation(m.conversationId)}>Open conversation <ArrowUpRight size={14}/></button></div>):<EmptyState icon={Heart} title="Nothing here just yet" detail="Save a shared memory from a conversation's shared space."/ >}</div></div>}
      {view==="events"&&<div className="page-scroll"><PageHeader eyebrow="MAKE A LITTLE PLAN" title="Events" detail="Plans made with your people." action={()=>{const c=data.conversations.find(x=>x.isGroup);if(c){setActiveId(c.id);setModal({type:"event"});}else notifyError("Create a group first.");}}/><div className="event-page-list">{data.events.length?data.events.map(e=><div className="event-page-card" key={e.id}><div className="event-date"><b>{new Date(e.startsAt).getDate()}</b><small>{new Date(e.startsAt).toLocaleDateString([],{month:"short"})}</small></div><div><b>{e.title}</b><p>{e.description}</p><small>{fmtTime(e.startsAt)} · {e.location} · {e.creator}</small><div className="event-rsvp"><button className={e.myResponse==="yes"?"selected":""} onClick={()=>taskAction("event:"+e.id,"yes")}>Going</button><button className={e.myResponse==="maybe"?"selected":""} onClick={()=>taskAction("event:"+e.id,"maybe")}>Maybe</button><button className={e.myResponse==="no"?"selected":""} onClick={()=>taskAction("event:"+e.id,"no")}>Can't</button></div><AvailabilityPanel event={e} onVote={voteAvailability} onAddSlots={addAvailability} toastError={notifyError}/></div></div>):<EmptyState icon={CalendarDays} title="No plans on the calendar" detail="Create an event from a group conversation."/ >}</div></div>}
    </main>
    <nav className="mobile-nav" aria-label="Main navigation">{nav()}</nav>
    {modal&&<Modal modal={modal} close={()=>setModal(null)} data={data} active={active} user={user} submit={submitModal} update={(key,value)=>setModal(value)} toastError={notifyError}/>}
    {globalSearch&&<div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&setGlobalSearch(false)}><div className="new-modal search-modal"><div className="modal-head"><div><span className="eyebrow">FIND THE LITTLE THINGS</span><h2>Search Morrow</h2></div><button className="icon-button" onClick={()=>setGlobalSearch(false)}><X size={18}/></button></div><label className="search-field search-modal-field"><Search size={17}/><input autoFocus value={searchQuery} onChange={e=>runSearch(e.target.value)} placeholder="Search messages and conversations"/></label><div className="search-results">{searchResults.map(m=><button className="search-result" key={m.id} onClick={()=>{setGlobalSearch(false);openConversation(m.conversationId);}}><span><b>{m.conversationName} · {m.sender}</b><small>{m.content}</small></span><ArrowUpRight size={16}/></button>)}{searchQuery.length>=2&&!searchResults.length&&<div className="small-empty">No messages found for that search.</div>}</div><small className="demo-hint">Search runs across conversations you belong to.</small></div></div>}
    <CallOverlay ui={call.ui} onAnswer={call.answer} onDecline={()=>call.decline("user")} onHangup={call.hangup} onToggleMute={call.toggleMute} onToggleCamera={call.toggleCamera} onClose={call.dismissEnded} />
    {recording&&<div className="recording-pill"><span className="recording-dot"/> Recording voice message <button onClick={voiceAction}><Square size={14}/> Finish</button></div>}
    {toast&&<Notice onClose={()=>setToast("")}>{toast}</Notice>}
  </div>;
}

export default App;