import React, { useEffect, useState } from "react";
import { API_BASE_URL, apiUrl, resolveApiPayload } from "./network.js";
import { ArrowDownToLine, ArrowUpRight, Bell, CalendarClock, CalendarDays, Check, Clock3, Copy, ExternalLink, FileArchive, FileText, Heart, Leaf, Link2, LoaderCircle, MessageCircle, Pin, Plus, QrCode, RefreshCw, ShieldCheck, Trash2, UserRound, X } from "lucide-react";

async function request(url, options = {}) {
  const response = await fetch(apiUrl(url), { ...options, credentials: API_BASE_URL ? "include" : "same-origin", signal: options.signal || AbortSignal.timeout(12000), headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...(options.headers || {}) } });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Something went wrong.");
  return resolveApiPayload(result);
}
const dateTime = value => new Date(value).toLocaleString([], { dateStyle:"medium", timeStyle:"short" });
const shortDate = value => new Date(value).toLocaleDateString([], { day:"numeric", month:"short" });

export function TodayPage({ data, onCreateNote, onCancelScheduled, onCancelReminder, onOpenConversation, onExport, onBackup, onOpenSaved, onOpenSettings, toastError }) {
  const [note,setNote] = useState(data.dailyNotes?.find(n=>n.mine)?.content || "");
  const [busy,setBusy] = useState(false);
  const ownNote=data.dailyNotes?.find(n=>n.mine);
  async function saveNote() {
    setBusy(true);
    try { await onCreateNote(note); }
    catch (error) { toastError(error.message); }
    finally { setBusy(false); }
  }
  return <div className="page-scroll today-page">
    <div className="page-header"><div><span className="eyebrow">A GENTLE LOOK AHEAD</span><h1>Your day</h1><p>Messages to send, little things to remember, and people around today.</p></div><div className="today-date">{new Date().toLocaleDateString([], {weekday:"long",month:"long",day:"numeric"})}</div></div>
    <div className="today-grid">
      <section className="today-card today-note-card">
        <div className="today-card-title"><span className="today-icon"><Leaf size={18}/></span><div><span className="eyebrow">A SMALL UPDATE</span><h2>Daily note</h2></div><span className="today-expiry">24 hours</span></div>
        <p className="today-description">Leave a little note for your circle. It disappears tomorrow.</p>
        <textarea value={note} onChange={e=>setNote(e.target.value.slice(0,180))} maxLength={180} placeholder="A little hello, a plan, or what you're up to..." rows={3}/>
        <div className="today-note-foot"><small>{note.length}/180 {ownNote ? "· Your note is visible to your circle" : "· Only people in your circle can see it"}</small><button className="primary-button" disabled={!note.trim()||busy} onClick={saveNote}>{busy?"Saving…":ownNote?"Update note":"Share note"}</button></div>
        {ownNote && <button className="clear-note" onClick={()=>onCreateNote("")}>Remove today's note</button>}
      </section>
      <section className="today-card">
        <div className="today-card-title"><span className="today-icon blue"><CalendarClock size={18}/></span><div><span className="eyebrow">NOT YET SENT</span><h2>Scheduled messages</h2></div><span className="today-count">{data.scheduled?.length||0}</span></div>
        {data.scheduled?.length ? data.scheduled.map(item=><div className="today-row" key={item.id}><div className="today-row-copy"><b>{item.conversationName}</b><p>{item.content}</p><small><Clock3 size={12}/>{dateTime(item.sendAt)}</small></div><button className="quiet-icon-button" title="Cancel scheduled message" onClick={()=>onCancelScheduled(item.id)}><X size={15}/></button></div>):<div className="today-empty">Nothing waiting to be sent. Schedule a message from any conversation.</div>}
      </section>
      <section className="today-card">
        <div className="today-card-title"><span className="today-icon peach"><Bell size={18}/></span><div><span className="eyebrow">DON'T FORGET</span><h2>Message reminders</h2></div><span className="today-count">{data.reminders?.length||0}</span></div>
        {data.reminders?.length ? data.reminders.map(item=><div className="today-row" key={item.id}><div className="today-row-copy"><b>{item.conversationName}</b><p>{item.note||item.content}</p><small><Clock3 size={12}/>{dateTime(item.remindAt)}</small><button className="inline-link" onClick={()=>onOpenConversation(item.conversationId)}>Open conversation <ArrowUpRight size={13}/></button></div><button className="quiet-icon-button" title="Cancel reminder" onClick={()=>onCancelReminder(item.id)}><X size={15}/></button></div>):<div className="today-empty">Save a message reminder from its message menu to revisit it later.</div>}
      </section>
      <section className="today-card">
        <div className="today-card-title"><span className="today-icon lavender"><Heart size={18}/></span><div><span className="eyebrow">YOUR LITTLE CORNER</span><h2>Quick links</h2></div></div>
        <button className="today-link-row" onClick={onOpenSaved}><span><FileText size={16}/> Saved messages</span><ArrowUpRight size={15}/></button>
        <button className="today-link-row" onClick={onOpenSettings}><span><UserRound size={16}/> Profile & devices</span><ArrowUpRight size={15}/></button>
        <button className="today-link-row" onClick={onExport}><span><ArrowDownToLine size={16}/> Export my conversations</span><ArrowUpRight size={15}/></button>
        {data.user?.isAdmin && <button className="today-link-row" onClick={onBackup}><span><FileArchive size={16}/> Create server backup</span><ArrowUpRight size={15}/></button>}
      </section>
      <section className="today-card people-notes-card">
        <div className="today-card-title"><span className="today-icon mint"><MessageCircle size={18}/></span><div><span className="eyebrow">A LITTLE HELLO</span><h2>Notes from your circle</h2></div></div>
        {data.dailyNotes?.filter(n=>!n.mine).length ? data.dailyNotes.filter(n=>!n.mine).map(item=><div className="daily-note-row" key={item.id}><span className="daily-note-avatar">{item.avatarUrl?<img src={item.avatarUrl} alt=""/>:item.name.split(" ").map(x=>x[0]).slice(0,2).join("")}</span><div><b>{item.name}</b><p>{item.content}</p><small>Shared {shortDate(item.createdAt)} · expires {dateTime(item.expiresAt)}</small></div></div>):<div className="today-empty">When people in your circle share a daily note, you'll see it here.</div>}
      </section>
    </div>
  </div>;
}

export function NoticeboardPage({ conversation, user, onBack, onOpenConversation, toastError }) {
  const [board,setBoard]=useState({notices:[],pinnedMessages:[]});
  const [title,setTitle]=useState("");
  const [content,setContent]=useState("");
  const [announcement,setAnnouncement]=useState(false);
  const canAnnounce=Boolean(conversation?.members?.some(member=>member.id===user?.id&&member.role==="owner"));
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  async function load() { if(!conversation)return; setLoading(true);try{setBoard(await request("/api/conversations/"+conversation.id+"/board"));}catch(e){toastError(e.message);}finally{setLoading(false);} }
  useEffect(()=>{load();},[conversation?.id]);
  async function addNotice(e) { e.preventDefault();setBusy(true);try{await request("/api/conversations/"+conversation.id+"/board",{method:"POST",body:JSON.stringify({title,content,announcement})});setTitle("");setContent("");setAnnouncement(false);await load();}catch(e){toastError(e.message);}finally{setBusy(false);} }
  async function removeNotice(id) { try{await request("/api/noticeboard/"+id,{method:"DELETE"});await load();}catch(e){toastError(e.message);} }
  if(!conversation)return <div className="page-scroll"><div className="board-empty">Choose a conversation first.</div></div>;
  return <div className="page-scroll board-page">
    <div className="page-header"><div><span className="eyebrow">KEEP THE IMPORTANT THINGS CLOSE</span><h1>Noticeboard</h1><p>{conversation.name} · A tidy place for useful details.</p></div><button className="secondary-button board-back" onClick={onBack}>Back to chat</button></div>
    <div className="board-layout">
      <section className="today-card board-create">
        <div className="today-card-title"><span className="today-icon"><Pin size={18}/></span><div><span className="eyebrow">PIN SOMETHING USEFUL</span><h2>New board note</h2></div></div>
        <form onSubmit={addNotice}><label>Title<input value={title} onChange={e=>setTitle(e.target.value)} maxLength={100} placeholder="e.g. Sunday plan, group rules, useful link" required/></label><label>Details<textarea value={content} onChange={e=>setContent(e.target.value)} maxLength={2000} rows={5} placeholder="Keep the important details here..." required/></label>{canAnnounce&&<label className="announcement-check"><input type="checkbox" checked={announcement} onChange={e=>setAnnouncement(e.target.checked)}/><span><b>Publish as group announcement</b><small>Notifies members who have announcements enabled.</small></span></label>}<button className="primary-button" disabled={busy||!title.trim()||!content.trim()}><Plus size={15}/>{busy?"Saving…":announcement?"Publish announcement":"Add to noticeboard"}</button></form>
      </section>
      <section className="board-content">
        <div className="board-section-head"><div><span className="eyebrow">PINNED FOR EVERYONE</span><h2>Board notes</h2></div><span className="today-count">{board.notices.length}</span></div>
        {loading?<div className="today-empty">Loading the noticeboard…</div>:board.notices.length?board.notices.map(item=><article className={"board-note"+(item.isAnnouncement?" board-note--announcement":"")} key={item.id}><div className="board-note-top"><span className="board-note-pin">{item.isAnnouncement?<Bell size={14}/>:<Pin size={14}/>}</span>{item.isAnnouncement&&<span className="announcement-tag">ANNOUNCEMENT</span>}<small>{item.creator} · {dateTime(item.updatedAt)}</small>{item.canDelete&&<button className="quiet-icon-button" onClick={()=>removeNotice(item.id)} title="Remove note"><Trash2 size={14}/></button>}</div><h3>{item.title}</h3><p>{item.content}</p></article>):<div className="today-empty">The board is clear. Add practical details the group should be able to find quickly.</div>}
        <div className="board-section-head pinned-messages-head"><div><span className="eyebrow">SAVED IN THIS CONVERSATION</span><h2>Pinned messages</h2></div><span className="today-count">{board.pinnedMessages.length}</span></div>
        {board.pinnedMessages.map(item=><button className="board-message" key={item.id} onClick={()=>onOpenConversation(conversation.id)}><span><b>{item.sender}</b><p>{item.content}</p><small>{dateTime(item.createdAt)}</small></span><ArrowUpRight size={16}/></button>)}
      </section>
    </div>
  </div>;
}

export function IdentityCard({ user, toastError }) {
  const [card,setCard]=useState(null);
  const [busy,setBusy]=useState(false);
  useEffect(()=>{let alive=true;request("/api/profile/qr").then(r=>alive&&setCard(r)).catch(e=>toastError(e.message));return()=>{alive=false;};},[user?.id]);
  const shareUrl=card?.url||((location.origin)+"/p/"+user.username);
  async function share() {
    try { if(navigator.share) await navigator.share({title:"Find me on Morrow",text:"Let's keep in touch.",url:shareUrl}); else {await navigator.clipboard.writeText(shareUrl);toastError("Profile link copied.");} }
    catch(e){if(e.name!=="AbortError")toastError(e.message);}
  }
  return <section className="identity-card">
    <div className="identity-card-copy"><span className="eyebrow">YOUR MORROW ID</span><h3>{user.name}</h3><p>@{user.username} · {user.status||"Around today"}</p><small>Share your profile card so friends can find you.</small><button className="secondary-button" onClick={share}><Link2 size={14}/> Share profile link</button></div>
    {card?.data?<img className="identity-qr" src={card.data} alt="QR code for your Morrow profile"/>:<span className="identity-qr-placeholder"><QrCode size={32}/></span>}
  </section>;
}

export function PublicProfilePage({ username }) {
  const [profile,setProfile]=useState(null);
  const [error,setError]=useState("");
  useEffect(()=>{let alive=true;request("/api/public-profile/"+encodeURIComponent(username)).then(r=>alive&&setProfile(r.profile)).catch(e=>alive&&setError(e.message));return()=>{alive=false;};},[username]);
  if(error)return <div className="public-profile-shell"><div className="public-profile-card"><Leaf size={28}/><h1>Profile not found</h1><p>This Morrow profile may have changed or been removed.</p><a href="/">Open Morrow</a></div></div>;
  if(!profile)return <div className="loading-screen"><Leaf size={22}/><b>Finding your person…</b></div>;
  return <div className="public-profile-shell"><div className="public-profile-card"><div className="public-profile-leaf"><Leaf size={20}/></div><div className="public-profile-avatar">{profile.avatarUrl?<img src={profile.avatarUrl} alt=""/>:profile.name.split(" ").map(x=>x[0]).slice(0,2).join("")}</div><span className="eyebrow">A MORROW PROFILE</span><h1>{profile.name}</h1><b>@{profile.username}</b><p className="public-profile-status">{profile.status||"Around today"}</p>{profile.bio&&<p>{profile.bio}</p>}<a className="primary-button" href={"/?add="+encodeURIComponent(profile.username)}>Find them on Morrow <ArrowUpRight size={16}/></a><small>Private conversations begin after both accounts connect.</small></div></div>;
}

export function AvailabilityPanel({ event, onVote, onAddSlots, toastError }) {
  const [adding,setAdding]=useState(false);
  const [first,setFirst]=useState("");
  const [second,setSecond]=useState("");
  const [third,setThird]=useState("");
  async function save() {
    const slots=[first,second,third].filter(Boolean).map(value=>({label:new Date(value).toLocaleString([], {weekday:"short",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}),startsAt:new Date(value).toISOString()}));
    if(slots.length<2){toastError("Add at least two possible times.");return;}
    await onAddSlots(event.id,slots);setAdding(false);setFirst("");setSecond("");setThird("");
  }
  return <div className="availability-box">
    <div className="availability-title"><CalendarDays size={15}/><b>Find a time that works</b>{event.availability?.length>0&&<small>{event.availability.length} options</small>}</div>
    {event.availability?.map(slot=><div className="availability-slot" key={slot.id}><div><b>{slot.label}</b><small>{slot.yes_count} yes · {slot.maybe_count} maybe</small></div><div className="availability-actions">{["yes","maybe","no"].map(value=><button key={value} className={slot.my_response===value?"selected":""} onClick={()=>onVote(slot.id,value)}>{value==="yes"?"Works":value==="maybe"?"Maybe":"Can't"}</button>)}</div></div>)}
    {!event.availability?.length&&<p className="today-empty">Ask the group to choose from a few possible times.</p>}
    {adding?<div className="availability-add"><label>Option one<input type="datetime-local" value={first} onChange={e=>setFirst(e.target.value)}/></label><label>Option two<input type="datetime-local" value={second} onChange={e=>setSecond(e.target.value)}/></label><label>Option three (optional)<input type="datetime-local" value={third} onChange={e=>setThird(e.target.value)}/></label><div><button className="secondary-button" onClick={()=>setAdding(false)}>Cancel</button><button className="primary-button" onClick={save}>Add times</button></div></div>:<button className="inline-link" onClick={()=>setAdding(true)}><Plus size={13}/> Add availability options</button>}
  </div>;
}
