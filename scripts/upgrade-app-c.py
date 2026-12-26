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
"""<div className="event-rsvp"><button className={e.myResponse==="yes"?"selected":""} onClick={()=>taskAction("event:"+e.id,"yes")}>Going</button><button className={e.myResponse==="maybe"?"selected":""} onClick={()=>taskAction("event:"+e.id,"maybe")}>Maybe</button><button className={e.myResponse==="no"?"selected":""} onClick={()=>taskAction("event:"+e.id,"no")}>Can't</button></div>""",
"""<div className="event-rsvp"><button className={e.myResponse==="yes"?"selected":""} onClick={()=>taskAction("event:"+e.id,"yes")}>Going</button><button className={e.myResponse==="maybe"?"selected":""} onClick={()=>taskAction("event:"+e.id,"maybe")}>Maybe</button><button className={e.myResponse==="no"?"selected":""} onClick={()=>taskAction("event:"+e.id,"no")}>Can't</button></div><AvailabilityPanel event={e} onVote={voteAvailability} onAddSlots={addAvailability} toastError={notifyError}/>""",
"availability in events view"
)
rep(
'  if(loading)return <div className="loading-screen"><span className="brand-mark"><Leaf size={21}/></span><b>morrow.</b><small>Finding your space...</small></div>;\n  if(!user)return <AuthScreen onAuthed={authed}/>;',
'''  if(window.location.pathname.startsWith("/p/")) return <PublicProfilePage username={decodeURIComponent(window.location.pathname.slice(3).split("/")[0])}/>;
  if(loading)return <div className="loading-screen"><span className="brand-mark"><Leaf size={21}/></span><b>morrow.</b><small>Finding your space...</small></div>;
  if(!user)return <AuthScreen onAuthed={authed}/>;''',
"public profile route"
)
rep(
'      {view==="settings"&&<SettingsPage user={user} onSaveProfile={profileSave} onLogout={logout} browserNotifications={browserNotifications} setBrowserNotifications={toggleNotifications}/>}',
'''      {view==="settings"&&<SettingsPage user={user} onSaveProfile={profileSave} onLogout={logout} browserNotifications={browserNotifications} setBrowserNotifications={toggleNotifications} pushEnabled={pushEnabled} onEnablePush={enablePush} sessions={data.sessions||[]} onRevokeSession={revokeSession} onExport={exportData} onBackup={createBackup} onUploadAvatar={uploadAvatar} canInstall={Boolean(installPrompt)} onInstall={installMorrow} toastError={notifyError}/>}
      {view==="today"&&<TodayPage data={{...data,user}} onCreateNote={createDailyNote} onCancelScheduled={cancelScheduled} onCancelReminder={cancelReminder} onOpenConversation={openConversation} onExport={exportData} onBackup={createBackup} onOpenSaved={()=>setView("saved")} onOpenSettings={()=>setView("settings")} toastError={notifyError}/>}
      {view==="board"&&<NoticeboardPage key={active?.id+":"+pendingNoticeRefresh} conversation={active} onBack={()=>{setView("chats");setMobileChatOpen(true);}} onOpenConversation={openConversation} toastError={notifyError}/>}''',
"settings today board views"
)
rep(
"""<div className="event-rsvp"><button className={e.myResponse==="yes"?"selected":""} onClick={()=>taskAction("event:"+e.id,"yes")}>Going</button><button className={e.myResponse==="maybe"?"selected":""} onClick={()=>taskAction("event:"+e.id,"maybe")}>Maybe</button><button className={e.myResponse==="no"?"selected":""} onClick={()=>taskAction("event:"+e.id,"no")}>Can't</button></div>""",
"""<div className="event-rsvp"><button className={e.myResponse==="yes"?"selected":""} onClick={()=>taskAction("event:"+e.id,"yes")}>Going</button><button className={e.myResponse==="maybe"?"selected":""} onClick={()=>taskAction("event:"+e.id,"maybe")}>Maybe</button><button className={e.myResponse==="no"?"selected":""} onClick={()=>taskAction("event:"+e.id,"no")}>Can't</button></div><AvailabilityPanel event={e} onVote={voteAvailability} onAddSlots={addAvailability} toastError={notifyError}/>""",
"availability in events view"
)
rep(
'        <ConversationView conversation={active} user={user} data={data} draft={draft} setDraft={changeDraft} busy={busy} voiceDraft={voiceDraft}',
'        <ConversationView conversation={active} user={user} data={data} draft={draft} setDraft={changeDraft} busy={busy} voiceDraft={voiceDraft}',
"conversation mount anchor"
)
rep(
'onMessageAction={messageAction} onVote={vote} onOpenSettings={()=>setModal',
'onMessageAction={messageAction} onVote={vote} onRemind={message=>setModal({type:"reminder",initial:{messageId:message.id,messagePreview:message.content,remindAt:toLocalInput(Date.now()+3600000),note:""}})} onSchedule={()=>setModal({type:"schedule",initial:{content:draft,sendAt:toLocalInput(Date.now()+3600000)}})} onOpenBoard={()=>{setView("board");setMobileChatOpen(false);}} onOpenSettings={()=>setModal',
"conversation actions wiring"
)
rep(
'<SettingsPage user={user} onSaveProfile={profileSave} onLogout={logout} browserNotifications={browserNotifications}',
'<SettingsPage user={user} onSaveProfile={profileSave} onLogout={logout} browserNotifications={browserNotifications}',
"settings props anchor"
)
rep(
'    <NavItem active={view==="saved"} icon={Bookmark} label={mobile?"Saved":"Saved messages"} onClick={()=>{setView("saved");setMobileChatOpen(false);}}/>',
'    {!mobile&&<NavItem active={view==="saved"} icon={Bookmark} label="Saved messages" onClick={()=>{setView("saved");setMobileChatOpen(false);}}/>}',
"mobile nav saved collapse"
)
rep(
'        {view==="chats"&&<div className="online-section">',
'        {view==="chats"&&<div className="online-section">',
"online strip unchanged"
)
p.write_text(s)
print("app patch C written",len(s),"chars")
