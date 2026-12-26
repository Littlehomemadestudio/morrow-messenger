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
'  Archive, ArrowLeft, ArrowUpRight, AtSign, Bell, Bookmark, CalendarDays,',
'  Archive, ArrowLeft, ArrowUpRight, ArrowDownToLine, AtSign, Bell, Bookmark, CalendarDays,',
"download icon import"
)
rep(
'  const [typingByConversation,setTypingByConversation]=useState({});',
'''  const [typingByConversation,setTypingByConversation]=useState({});
  const [pushEnabled,setPushEnabled]=useState(false);
  const [swRegistration,setSwRegistration]=useState(null);
  const [installPrompt,setInstallPrompt]=useState(null);
  const [offlineQueue,setOfflineQueue]=useState(()=>{try{return JSON.parse(localStorage.getItem("morrow-offline-queue")||"[]");}catch{return [];}});
  const [pendingNoticeRefresh,setPendingNoticeRefresh]=useState(0);''',
"new app state"
)
rep(
'  useEffect(()=>{\n    let alive=true;\n    api("/api/session").then(async r=>{',
'''  useEffect(()=>{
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
    api("/api/session").then(async r=>{''',
"pwa registration"
)
rep(
'    socket.on("conversation:invited",({conversationId})=>{socket.emit("conversation:join",conversationId);refresh().catch(()=>{});});',
'''    socket.on("conversation:invited",({conversationId})=>{socket.emit("conversation:join",conversationId);refresh().catch(()=>{});});
    socket.on("reminder:due",payload=>{setToast(payload.note||payload.content||"A message reminder is ready.");refresh().catch(()=>{});});
    socket.on("scheduled:sent",()=>{setToast("A scheduled message was sent.");refresh().catch(()=>{});});
    socket.on("notes:updated",()=>refresh().catch(()=>{}));
    socket.on("board:updated",()=>setPendingNoticeRefresh(value=>value+1));''',
"live new events"
)
rep(
'  useEffect(()=>{localStorage.setItem("morrow-browser-notifications",String(browserNotifications));},[browserNotifications]);',
'''  useEffect(()=>{localStorage.setItem("morrow-browser-notifications",String(browserNotifications));},[browserNotifications]);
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
  },[user,offlineQueue.length,refresh]);''',
"offline queue persistence"
)
rep(
'  async function sendMessage(){if(!draft.trim()||!active)return;setBusy(true);try{await api("/api/messages",{method:"POST",body:JSON.stringify({conversationId:active.id,content:draft.trim(),replyToId:replyTo?.id||null})});setDraft("");setDrafts(current=>({...current,[active.id]:""}));setReplyTo(null);await refresh();}catch(e){notifyError(e.message);}finally{setBusy(false);}}',
'''  async function sendMessage(){if(!draft.trim()||!active)return;setBusy(true);const payload={conversationId:active.id,content:draft.trim(),replyToId:replyTo?.id||null};try{await api("/api/messages",{method:"POST",body:JSON.stringify(payload)});setDraft("");setDrafts(current=>({...current,[active.id]:""}));setReplyTo(null);await refresh();}catch(e){const queued={...payload,id:Date.now()};setOfflineQueue(current=>[...current,queued]);setDraft("");setDrafts(current=>({...current,[active.id]:""}));setReplyTo(null);notifyError("Connection unavailable. Your message is saved and will retry automatically.");}finally{setBusy(false);}}''',
"offline message queue"
)
rep(
'      if(action==="forward"){setModal({type:"forward",message});return;}\n      await refresh();',
'''      if(action==="forward"){setModal({type:"forward",message});return;}
      if(action==="remind"){setModal({type:"reminder",initial:{messageId:message.id,messagePreview:message.content,remindAt:new Date(Date.now()+3600000-Date.now()%60000).toISOString().slice(0,16),note:""}});return;}
      await refresh();''',
"reminder message action"
)
rep(
'    if(type==="poll"){await api("/api/conversations/"+active.id+"/polls",{method:"POST",body:JSON.stringify({...fields,options:fields.options.filter(x=>x.trim())})});await refresh();return;}',
'''    if(type==="poll"){await api("/api/conversations/"+active.id+"/polls",{method:"POST",body:JSON.stringify({...fields,options:fields.options.filter(x=>x.trim())})});await refresh();return;}
    if(type==="schedule"){await api("/api/scheduled",{method:"POST",body:JSON.stringify({conversationId:active.id,content:fields.content,sendAt:new Date(fields.sendAt).getTime()})});setDraft("");setDrafts(current=>({...current,[active.id]:""}));await refresh();setToast("Message scheduled.");return;}
    if(type==="reminder"){await api("/api/reminders",{method:"POST",body:JSON.stringify({messageId:fields.messageId,remindAt:new Date(fields.remindAt).getTime(),note:fields.note})});await refresh();setToast("Reminder saved.");return;}''',
"scheduled and reminder submit"
)
rep(
'  async function profileSave(profile){const r=await api("/api/profile",{method:"PATCH",body:JSON.stringify(profile)});setUser(r.user);await refresh();}',
'''  async function profileSave(profile){const r=await api("/api/profile",{method:"PATCH",body:JSON.stringify(profile)});setUser(r.user);await refresh();}
  async function createDailyNote(content){if(!content.trim())await api("/api/notes",{method:"DELETE"});else await api("/api/notes",{method:"POST",body:JSON.stringify({content})});await refresh();}
  async function cancelScheduled(id){await api("/api/scheduled/"+id,{method:"DELETE"});await refresh();}
  async function cancelReminder(id){await api("/api/reminders/"+id,{method:"DELETE"});await refresh();}
  async function exportData(){window.location.href="/api/export";}
  async function createBackup(){try{const result=await api("/api/admin/backup",{method:"POST"});window.location.href=result.path;setToast("A database backup was created.");}catch(e){notifyError(e.message);}}
  async function revokeSession(id){try{await api("/api/sessions/"+id,{method:"DELETE"});await refresh();}catch(e){notifyError(e.message);}}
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
  async function installMorrow(){if(!installPrompt)return;installPrompt.prompt();await installPrompt.userChoice;setInstallPrompt(null);}
  async function addAvailability(eventId,slots){await api("/api/events/"+eventId+"/availability",{method:"POST",body:JSON.stringify({slots})});await refresh();}
  async function voteAvailability(slotId,response){await api("/api/availability/"+slotId+"/vote",{method:"POST",body:JSON.stringify({response})});await refresh();}''',
"profile & utility functions"
)
p.write_text(s)
print("app patch B written",len(s),"chars")
