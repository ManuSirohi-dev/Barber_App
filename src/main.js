import './styles.css';
import {createUserWithEmailAndPassword,signInWithEmailAndPassword,sendPasswordResetEmail,sendEmailVerification,onAuthStateChanged,signOut} from 'firebase/auth';
import {doc,setDoc,updateDoc,collection,query,where,onSnapshot,writeBatch,getDoc,deleteDoc} from 'firebase/firestore';
import {auth,fs,isConfigured} from './firebase.js';
import {h,toMin,fmt,pad,dstr,today,nowMin,money,niceDate} from './utils.js';

const SAMPLE=[["Men’s Haircut",150,30],["Kids Haircut",100,20],["Beard Trimming",80,15],["Haircut + Beard",200,40],["Hair Shaving",60,15],["Hair Styling",150,30],["Hair Colouring",500,60],["Hair Spa",600,60],["Head Massage",150,20],["Facial",400,45]];
const app=document.getElementById('app');
let db=null,uid=null,authName='',authEmail='',signingUp=null,unsubs=[],started=false,role='customer',barbers=[],bookings=[],slots=[],coupons=[],live=[],loaded={b:false,k:false,s:false};
const svcLine=k=>k.services.map(s=>s.name).join(', ')+' · '+money(k.price)+(k.discount?' (saved '+money(k.discount)+' · '+k.offer+')':'');
const LABEL={pending:'Waiting for barber',approved:'Approved',rejected:'Rejected',cancelled:'Cancelled'};
function toast(m){const t=h('div',{class:'toast',role:'status'},m);document.body.append(t);setTimeout(()=>t.remove(),3200)}
function go(fn){live=[];app.replaceChildren();fn()}
const refresh=()=>live.forEach(f=>f());
const active=b=>b.status==='pending'||b.status==='approved';
const barberOf=id=>barbers.find(b=>b.id===id);
const slotKeys=(bid,date,s,e)=>{const o=[];for(let t=s;t<e;t+=30)o.push(bid+'_'+date+'_'+t);return o};
function freeSlots(b,date,dur){
  const out=[];if(!b||!date||!dur)return out;
  const open=toMin(b.open),close=toMin(b.close),taken=new Set(slots.map(x=>x.id));
  for(let s=open;s+dur<=close;s+=30){
    const past=date===today()&&s<=nowMin();
    const clash=slotKeys(b.id,date,s,s+dur).some(k=>taken.has(k));
    out.push({s,ok:!past&&!clash});
  }
  return out;
}
function roleButtons(){
  const box=document.getElementById('roles');box.replaceChildren();
  if(!uid)return;
  box.append(h('span',{style:'font-size:13px;color:#d9d4c7;align-self:center'},authEmail+' · '+(role==='barber'?'Barber':'Customer')),
    h('button',{onclick:()=>signOut(auth)},'Sign out'));
}
function start(){roleButtons();if(role==='customer')customerHome('find');else barberHome()}

/* ---------- Customer ---------- */
function tabs(cur,items,fn){return h('div',{class:'tabs'},items.map(([k,l])=>h('button',{class:cur===k?'on':'',onclick:()=>fn(k)},l)))}
function customerHome(tab){
  go(()=>{
    app.append(tabs(tab,[['find','Find a barber'],['mine','My bookings']],customerHome));
    tab==='find'?customerFind():customerBookings();
  });
}
function customerFind(){
  const q=h('input',{class:'in',placeholder:'Search by barber, salon or city','aria-label':'Search barbers'});
  const list=h('div');app.append(q,list);
  const draw=()=>{
    list.replaceChildren();const t=q.value.toLowerCase();
    const bs=barbers.filter(b=>(b.name+' '+b.salon+' '+b.city).toLowerCase().includes(t));
    if(!bs.length){list.append(h('p',{class:'empty'},barbers.length?'No barbers match your search.':'No barbers have registered yet. A barber can join from the Barber tab.'));return}
    bs.forEach(b=>list.append(h('div',{class:'card'},
      h('h3',{},b.name),h('div',{class:'muted'},b.salon+' · '+b.city+(b.phone?' · '+b.phone:'')),
      h('div',{class:'muted'},'Open '+fmt(toMin(b.open))+' – '+fmt(toMin(b.close))),
      h('div',{style:'margin:8px 0'},b.newPct>0&&h('span',{class:'chip',style:'border-color:var(--gold);color:var(--gold)'},'🎉 '+b.newPct+'% off for new customers'),b.services.map(s=>h('span',{class:'chip'},s.name+' · '+money(s.price)+' · '+s.mins+' min'))),
      h('button',{class:'btn',onclick:()=>bookView(b.id)},'Book appointment'))));
  };
  q.addEventListener('input',draw);live.push(draw);draw();
}
function bookView(barberId){
  go(()=>{
    const b0=barberOf(barberId);if(!b0){customerHome('find');return}
    const sel=new Set();let time=null,applied=null;
    const couponIn=h('input',{class:'in',placeholder:'Coupon code',maxlength:'20',style:'flex:1;min-width:140px','aria-label':'Coupon code'});
    const applyBtn=h('button',{class:'btn ghost',type:'button'},'Apply'),couponMsg=h('p',{class:'muted',role:'status'});
    const dateIn=h('input',{type:'date',class:'in',min:today(),value:today(),'aria-label':'Date'});
    const nameIn=h('input',{class:'in',placeholder:'Your name',maxlength:'60',value:authName});
    const noteIn=h('textarea',{rows:'2',placeholder:'Anything the barber should know (optional)',maxlength:'200'});
    const slotsEl=h('div',{class:'slots'});const sum=h('p',{class:'muted'});
    const bookBtn=h('button',{class:'btn',disabled:true},'Request appointment');
    const isNew=()=>!bookings.some(k=>k.customerId===uid);
    const offer=()=>{const b=barberOf(barberId);let best=null;
      if(isNew()&&b&&b.newPct>0)best={pct:b.newPct,label:'New customer offer'};
      if(applied&&(!best||applied.pct>best.pct))best={pct:applied.pct,label:'Coupon '+applied.code};
      return best};
    const disc=()=>{const o=offer();return o?Math.round(total()*o.pct/100):0};
    const dur=()=>[...sel].reduce((a,i)=>a+barberOf(barberId).services[i].mins,0);
    const total=()=>[...sel].reduce((a,i)=>a+barberOf(barberId).services[i].price,0);
    const drawSlots=()=>{
      slotsEl.replaceChildren();const b=barberOf(barberId);
      if(!sel.size){slotsEl.append(h('span',{class:'muted'},'Choose at least one service first.'));time=null}
      else{
        const free=freeSlots(b,dateIn.value,dur());
        if(time!=null&&!free.some(x=>x.s===time&&x.ok))time=null;
        if(!free.length)slotsEl.append(h('span',{class:'muted'},'These services don’t fit in the working hours.'));
        free.forEach(x=>slotsEl.append(h('button',{class:'slot'+(time===x.s?' on':''),disabled:!x.ok,onclick:()=>{time=x.s;drawSlots()}},fmt(x.s))));
      }
      sum.textContent=sel.size?(disc()?'Subtotal '+money(total())+' − '+money(disc())+' ('+offer().label+') = Total '+money(total()-disc()):'Total '+money(total()))+' · about '+dur()+' min'+(time!=null?' · '+niceDate(dateIn.value)+', '+fmt(time)+' to '+fmt(time+dur()):''):'';
      bookBtn.disabled=!(sel.size&&time!=null);
    };
    live.push(drawSlots);
    dateIn.addEventListener('change',drawSlots);
    couponIn.addEventListener('input',()=>{applied=null;couponMsg.textContent='';drawSlots()});
    applyBtn.addEventListener('click',async()=>{
      const code=couponIn.value.trim().toUpperCase().replace(/[^A-Z0-9]/g,'');
      if(!code){applied=null;couponMsg.textContent='';drawSlots();return}
      try{const sn=await getDoc(doc(fs,'barbers',barberId,'coupons',code));const c=sn.exists()?sn.data():null;
        if(!c||!c.active||(c.expires&&c.expires<today())){applied=null;couponMsg.textContent='This code isn’t valid for this barber.'}
        else{applied={code,pct:c.pct};couponMsg.textContent='Code applied: '+c.pct+'% off.'}}
      catch(e){applied=null;couponMsg.textContent='Could not check the code. Try again.'}
      drawSlots();
    });
    bookBtn.addEventListener('click',async()=>{
      const name=nameIn.value.trim();if(!name){toast('Please enter your name.');nameIn.focus();return}
      if(!dateIn.value||dateIn.value<today()){toast('Pick a valid date.');return}
      const b=barberOf(barberId),d=dur();
      if(!freeSlots(b,dateIn.value,d).some(x=>x.s===time&&x.ok)){toast('Sorry, that slot was just taken. Pick another.');drawSlots();return}
      const id='b'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
      const items=[...sel].map(i=>b.services[i]);
      bookBtn.disabled=true;
      try{
        const bk={id,barberId,customerId:uid,customerEmail:authEmail,customerName:name,services:items.map(s=>({name:s.name,price:s.price,mins:s.mins})),price:total()-disc(),subtotal:total(),discount:disc(),offer:offer()?offer().label:'',date:dateIn.value,startMin:time,endMin:time+d,note:noteIn.value.trim(),status:'pending',createdAt:Date.now()};const wb=writeBatch(fs);wb.set(doc(fs,'bookings',id),bk);slotKeys(barberId,dateIn.value,time,time+d).forEach(k=>wb.set(doc(fs,'slots',k),{barberId,date:dateIn.value,customerId:uid,bookingId:id}));await wb.commit();if(!bookings.some(x=>x.id===id))bookings=bookings.concat(bk);
        toast('Request sent. The barber will approve it soon.');customerHome('mine');
      }catch(e){toast('Could not book. The slot may have just been taken.');drawSlots();bookBtn.disabled=false}
    });
    app.append(h('button',{class:'btn ghost',onclick:()=>customerHome('find')},'← Back'),
      h('div',{class:'card',style:'margin-top:12px'},h('h3',{},b0.name),h('div',{class:'muted'},b0.salon+' · '+b0.city)),
      h('h2',{},'1. Services'),
      h('div',{class:'card'},b0.services.map((s,i)=>h('label',{class:'svc'},
        h('input',{type:'checkbox',onchange:e=>{e.target.checked?sel.add(i):sel.delete(i);drawSlots()}}),
        h('span',{class:'grow'},s.name,h('div',{class:'muted'},s.mins+' min')),h('b',{},money(s.price))))),
      h('h2',{},'2. Date and time'),dateIn,slotsEl,sum,
      h('h2',{},'3. Your details'),nameIn,noteIn,h('label',{},'Coupon code (optional)'),h('div',{class:'row',style:'margin:4px 0'},couponIn,applyBtn),couponMsg,bookBtn);
    drawSlots();
  });
}
function customerBookings(){
  const list=h('div');app.append(list);
  const draw=()=>{
    list.replaceChildren();
    const mine=bookings.filter(k=>k.customerId===uid).sort((a,b)=>(b.date+pad(b.startMin)).localeCompare(a.date+pad(a.startMin)));
    if(!mine.length){list.append(h('p',{class:'empty'},'You have no bookings yet.'));return}
    mine.forEach(k=>{const b=barberOf(k.barberId);
      list.append(h('div',{class:'card'},
        h('div',{class:'row',style:'justify-content:space-between'},h('h3',{},b?b.name:'Barber'),h('span',{class:'badge '+k.status},LABEL[k.status]||k.status)),
        h('div',{class:'muted'},(b?b.salon+' · ':'')+niceDate(k.date)+', '+fmt(k.startMin)+' to '+fmt(k.endMin)),
        h('div',{},svcLine(k)),
        active(k)&&h('div',{style:'margin-top:8px'},h('button',{class:'btn bad',onclick:()=>setStatus(k.id,'cancelled')},'Cancel booking'))));
    });
  };
  live.push(draw);draw();
}
async function setStatus(id,status){
  try{
    const k=bookings.find(x=>x.id===id),wb=writeBatch(fs);
    wb.update(doc(fs,'bookings',id),{status});
    if(k&&(status==='rejected'||status==='cancelled'))slotKeys(k.barberId,k.date,k.startMin,k.endMin).forEach(x=>wb.delete(doc(fs,'slots',x)));
    await wb.commit();if(k)k.status=status;refresh();
    toast('Booking '+(LABEL[status]||status).toLowerCase()+'.');
  }catch(e){toast('Could not update. Try again.')}
}

/* ---------- Barber ---------- */
function barberHome(tab){
  const me=barberOf(uid);
  go(()=>{
    if(!loaded.b){app.append(h('p',{class:'empty'},'Loading…'));return}
    if(!me||tab==='profile'){barberForm(me);return}
    app.append(h('div',{class:'row',style:'justify-content:space-between;margin-bottom:12px'},
      h('div',{},h('h3',{style:'margin:0'},me.name),h('div',{class:'muted'},me.salon+' · '+me.city)),
      h('button',{class:'btn ghost',onclick:()=>barberHome('profile')},'Edit profile')));
    const box=h('div');app.append(box);
    const draw=()=>{
      box.replaceChildren();
      const mine=bookings.filter(k=>k.barberId===uid);
      const sort=a=>a.sort((x,y)=>(x.date+pad(x.startMin)).localeCompare(y.date+pad(y.startMin)));
      const part=(title,arr,empty,actions)=>{box.append(h('h2',{},title+' ('+arr.length+')'));
        if(!arr.length)box.append(h('p',{class:'muted'},empty));
        arr.forEach(k=>box.append(h('div',{class:'card'},
          h('div',{class:'row',style:'justify-content:space-between'},h('h3',{},k.customerName),h('span',{class:'badge '+k.status},LABEL[k.status])),
          h('div',{class:'muted'},niceDate(k.date)+', '+fmt(k.startMin)+' to '+fmt(k.endMin)),
          h('div',{},svcLine(k)),
          k.customerEmail&&h('div',{class:'muted'},k.customerEmail),
          k.note&&h('div',{class:'muted'},'Note: '+k.note),
          actions&&h('div',{class:'row',style:'margin-top:8px'},actions(k)))))};
      part('Pending requests',sort(mine.filter(k=>k.status==='pending')),'No requests waiting.',k=>[
        h('button',{class:'btn',onclick:()=>approve(k)},'Approve'),h('button',{class:'btn bad',onclick:()=>setStatus(k.id,'rejected')},'Reject')]);
      part('Upcoming approved',sort(mine.filter(k=>k.status==='approved'&&k.date>=today())),'Nothing approved yet.',k=>[
        h('button',{class:'btn bad',onclick:()=>setStatus(k.id,'cancelled')},'Cancel')]);
      part('History',sort(mine.filter(k=>!(k.status==='pending'||(k.status==='approved'&&k.date>=today())))).reverse(),'Nothing here yet.');
    };
    live.push(draw);draw();couponPanel();
  });
}
function couponPanel(){
  const fl='flex:1;min-width:120px';
  const code=h('input',{class:'in',placeholder:'Code, e.g. SAVE10',maxlength:'20',style:fl,'aria-label':'Coupon code'}),pct=h('input',{class:'in',type:'number',min:'1',max:'90',placeholder:'% off',style:fl,'aria-label':'Percent off'}),exp=h('input',{class:'in',type:'date',min:today(),style:fl,'aria-label':'Expiry date (optional)'});
  const add=h('button',{class:'btn'},'Add coupon'),list=h('div');
  add.addEventListener('click',async()=>{
    const c=code.value.trim().toUpperCase().replace(/[^A-Z0-9]/g,''),p=Math.round(+pct.value);
    if(c.length<3||!(p>=1&&p<=90)){toast('Use a code of 3 or more letters or numbers, and 1 to 90% off.');return}
    try{await setDoc(doc(fs,'barbers',uid,'coupons',c),{code:c,pct:p,active:true,expires:exp.value||''});code.value='';pct.value='';exp.value='';toast('Coupon '+c+' added.')}
    catch(e){toast('Could not save the coupon.')}
  });
  const draw=()=>{
    list.replaceChildren();if(!coupons.length)list.append(h('p',{class:'muted'},'No coupons yet.'));
    coupons.forEach(c=>list.append(h('div',{class:'card'},
      h('div',{class:'row',style:'justify-content:space-between'},h('h3',{},c.code+' · '+c.pct+'% off'),h('span',{class:'badge '+(c.active?'approved':'cancelled')},c.active?'Active':'Paused')),
      c.expires&&h('div',{class:'muted'},'Expires '+niceDate(c.expires)),
      h('div',{class:'row',style:'margin-top:8px'},
        h('button',{class:'btn ghost',onclick:()=>updateDoc(doc(fs,'barbers',uid,'coupons',c.code),{active:!c.active}).catch(()=>toast('Could not update.'))},c.active?'Pause':'Resume'),
        h('button',{class:'btn bad',onclick:()=>deleteDoc(doc(fs,'barbers',uid,'coupons',c.code)).catch(()=>toast('Could not delete.'))},'Delete')))));
  };
  live.push(draw);draw();
  app.append(h('h2',{},'Offers and coupons'),
    h('div',{class:'card'},h('p',{class:'muted',style:'margin:0 0 8px'},'Customers type a code when booking. Share codes on WhatsApp or social media. Your new-customer discount is set under Edit profile. Customers get the better of their offers, not both.'),h('div',{class:'row'},code,pct,exp,add)),list);
}
function approve(k){
  const clash=bookings.some(o=>o.id!==k.id&&o.barberId===k.barberId&&o.date===k.date&&o.status==='approved'&&k.startMin<o.endMin&&k.endMin>o.startMin);
  if(clash){toast('This overlaps an approved booking. Reject it or cancel the other one first.');return}
  setStatus(k.id,'approved');
}
function barberForm(me){
  const f={name:h('input',{class:'in',value:me?me.name:'',maxlength:'60'}),salon:h('input',{class:'in',value:me?me.salon:'',maxlength:'80'}),
    city:h('input',{class:'in',value:me?me.city:'',maxlength:'60'}),phone:h('input',{class:'in',type:'tel',value:me?me.phone||'':'',maxlength:'20'}),
    open:h('input',{class:'in',type:'time',value:me?me.open:'10:00'}),close:h('input',{class:'in',type:'time',value:me?me.close:'19:00'}),newPct:h('input',{class:'in',type:'number',min:'0',max:'50',value:me?me.newPct||0:10})};
  const rows=h('div');
  const addRow=(n='',p='',m='')=>{const r=h('div',{class:'svcrow'},h('input',{class:'in',placeholder:'Service',value:n,'aria-label':'Service name'}),
    h('input',{class:'in',type:'number',min:'0',placeholder:'₹ price',value:p,'aria-label':'Price'}),h('input',{class:'in',type:'number',min:'5',step:'5',placeholder:'Minutes',value:m,'aria-label':'Minutes'}),
    h('button',{class:'btn ghost',type:'button','aria-label':'Remove',onclick:()=>r.remove()},'✕'));rows.append(r)};
  (me?me.services:[]).forEach(s=>addRow(s.name,s.price,s.mins));if(!me)addRow();
  const save=h('button',{class:'btn'},me?'Save changes':'Register');
  save.addEventListener('click',async()=>{
    const services=[...rows.children].map(r=>{const i=r.querySelectorAll('input');return{name:i[0].value.trim(),price:Math.round(+i[1].value),mins:Math.round(+i[2].value)}}).filter(s=>s.name||s.price||s.mins);
    const bad=services.some(s=>!s.name||!(s.price>=0)||!(s.mins>=5));
    if(!f.name.value.trim()||!f.salon.value.trim()||!f.city.value.trim()){toast('Name, salon and city are required.');return}
    if(!f.open.value||!f.close.value||toMin(f.open.value)>=toMin(f.close.value)){toast('Closing time must be after opening time.');return}
    if(!services.length||bad){toast('Add at least one service with a name, price and minutes (5 or more).');return}
    save.disabled=true;
    try{const data={id:uid,email:authEmail,name:f.name.value.trim(),salon:f.salon.value.trim(),city:f.city.value.trim(),phone:f.phone.value.trim(),open:f.open.value,close:f.close.value,newPct:Math.max(0,Math.min(50,Math.round(+f.newPct.value)||0)),services,createdAt:me?me.createdAt:Date.now()};await db.doc('barbers/'+uid).set(data);barbers=barbers.filter(x=>x.id!==uid).concat(data);
      toast(me?'Profile saved.':'You are registered. Customers can now book you.');barberHome()}
    catch(e){toast('Could not save. Try again.');save.disabled=false}
  });
  app.append(h('h2',{style:'margin-top:0'},me?'Edit your profile':'Register as a barber'),
    h('label',{},'Your name',f.name),h('label',{},'Salon name',f.salon),h('label',{},'City',f.city),
    h('label',{},'Phone shown to customers (optional)',f.phone),
    h('div',{class:'row'},h('label',{style:'flex:1'},'Opens',f.open),h('label',{style:'flex:1'},'Closes',f.close)),
    h('label',{},'Discount for new customers: % off their first booking (0 turns it off)',f.newPct),h('h2',{},'Services and prices'),h('p',{class:'muted'},'Tap a suggestion to add it, then change the price and time to match yours.'),
    h('div',{class:'chips',style:'margin-bottom:10px'},SAMPLE.map(s=>h('button',{class:'chip',type:'button',onclick:()=>addRow(s[0],s[1],s[2])},'+ '+s[0]))),
    rows,h('button',{class:'btn ghost',type:'button',onclick:()=>addRow(),style:'margin:4px 0 14px'},'+ Add custom service'),
    h('div',{},save,me&&' ',me&&h('button',{class:'btn ghost',onclick:()=>barberHome()},'Cancel')));
}

/* ---------- Accounts (email + password) ---------- */
const AUTH_ERR={'auth/email-already-in-use':'This email is already registered. Please sign in.','auth/invalid-email':'Enter a valid email address.','auth/weak-password':'Password must be at least 6 characters.','auth/invalid-credential':'Wrong email or password.','auth/user-not-found':'Wrong email or password.','auth/wrong-password':'Wrong email or password.','auth/too-many-requests':'Too many attempts. Try again later.','auth/network-request-failed':'Network problem. Check your connection.'};
const authMsg=e=>AUTH_ERR[e&&e.code]||'Something went wrong. Please try again.';
const validEmail=e=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
function authScreen(mode){
  live=[];roleButtons();app.replaceChildren();
  const reg=mode==='register';
  const name=h('input',{class:'in',placeholder:'Your full name','aria-label':'Full name',maxlength:'60',autocomplete:'name'});
  const type=h('select',{'aria-label':'Account type'},h('option',{value:'customer'},'Customer: I want to book'),h('option',{value:'barber'},'Barber: I offer services'));
  const email=h('input',{class:'in',type:'email','aria-label':'Email',placeholder:'you@example.com (your user ID)',autocomplete:'email'});
  const pass=h('input',{class:'in',type:'password','aria-label':'Password',placeholder:reg?'Password (6 or more characters)':'Password',autocomplete:reg?'new-password':'current-password'});
  const submit=h('button',{class:'btn',type:'submit'},reg?'Create account':'Sign in');
  const form=h('form',{class:'card',novalidate:'',onsubmit:async e=>{
    e.preventDefault();const em=email.value.trim().toLowerCase();
    if(reg&&!name.value.trim()){toast('Enter your full name.');return}
    if(!validEmail(em)){toast('Enter a valid email address.');return}
    if(pass.value.length<6){toast('Password must be at least 6 characters.');return}
    submit.disabled=true;
    try{
      if(reg){signingUp={name:name.value.trim(),role:type.value};const c=await createUserWithEmailAndPassword(auth,em,pass.value);sendEmailVerification(c.user).catch(()=>{});toast('Account created. A verification email was sent to '+em+'.')}
      else await signInWithEmailAndPassword(auth,em,pass.value);
    }catch(err){signingUp=null;toast(authMsg(err));submit.disabled=false}
  }},
    reg&&h('label',{},'Full name',name),reg&&h('label',{},'I am a',type),h('label',{},'Email (your user ID)',email),h('label',{},'Password',pass),
    h('div',{class:'row'},submit,!reg&&h('button',{class:'btn ghost',type:'button',onclick:async()=>{
      const em=email.value.trim().toLowerCase();if(!validEmail(em)){toast('Type your email first.');return}
      try{await sendPasswordResetEmail(auth,em);toast('If this email is registered, a reset link has been sent.')}catch(err){toast(authMsg(err))}
    }},'Forgot password?')));
  app.append(h('h2',{style:'margin-top:0'},reg?'Create your account':'Welcome back'),
    h('div',{class:'tabs'},h('button',{class:reg?'':'on',onclick:()=>authScreen('signin')},'I have an account'),h('button',{class:reg?'on':'',onclick:()=>authScreen('register')},'New here? Register')),form);
}

/* ---------- Boot ---------- */
const msg=t=>app.replaceChildren(h('p',{class:'empty'},t));
if(!isConfigured){msg('Firebase is not configured. Copy .env.example to .env and fill in your Firebase values, then restart.')}
else{
  db={doc:p=>({set:d=>setDoc(doc(fs,...p.split('/')),d)})};
  const ready=()=>{if(loaded.b&&loaded.k&&loaded.s){if(!started){started=true;start()}else refresh()}};
  const fail=()=>msg('Could not load data. Check your connection and Firebase rules.');
  const teardown=()=>{unsubs.forEach(f=>f());unsubs=[];uid=null;barbers=[];bookings=[];slots=[];coupons=[];loaded={b:false,k:false,s:false};started=false;live=[]};
  const enter=prof=>{
    role=prof.role==='barber'?'barber':'customer';authName=prof.name||'';
    roleButtons();msg('Loading…');
    const mine={c:new Map(),b:new Map()},merge=()=>{bookings=[...new Map([...mine.c,...mine.b]).values()]};let k1=false,k2=false;
    unsubs.push(
      onSnapshot(collection(fs,'barbers'),s=>{barbers=s.docs.map(d=>d.data());loaded.b=true;ready()},fail),
      onSnapshot(query(collection(fs,'bookings'),where('customerId','==',uid)),s=>{mine.c=new Map(s.docs.map(d=>[d.id,d.data()]));merge();k1=true;loaded.k=k1&&k2;ready()},fail),
      onSnapshot(query(collection(fs,'bookings'),where('barberId','==',uid)),s=>{mine.b=new Map(s.docs.map(d=>[d.id,d.data()]));merge();k2=true;loaded.k=k1&&k2;ready()},fail),
      onSnapshot(collection(fs,'barbers',uid,'coupons'),s=>{coupons=s.docs.map(d=>d.data());refresh()},()=>{}),
      onSnapshot(query(collection(fs,'slots'),where('date','>=',today())),s=>{slots=s.docs.map(d=>({id:d.id}));loaded.s=true;ready()},fail));
  };
  const roleChooser=()=>{
    roleButtons();
    app.replaceChildren(h('div',{class:'card'},h('h3',{},'Choose your account type'),h('p',{class:'muted'},'Signed in as '+authEmail),
      h('div',{class:'row'},['customer','barber'].map(r=>h('button',{class:'btn',onclick:async()=>{
        const prof={email:authEmail,name:authName||authEmail,role:r,createdAt:Date.now()};
        try{await setDoc(doc(fs,'users',uid),prof);enter(prof)}catch(e){toast('Could not save your account type.')}
      }},r==='barber'?'I’m a barber':'I’m a customer')))));
  };
  onAuthStateChanged(auth,async u=>{
    teardown();
    if(!u){role='customer';authEmail='';authScreen('signin');return}
    uid=u.uid;authEmail=(u.email||'').toLowerCase();
    let prof=null;
    try{
      if(signingUp){prof={email:authEmail,name:signingUp.name,role:signingUp.role,createdAt:Date.now()};await setDoc(doc(fs,'users',uid),prof)}
      else{const sn=await getDoc(doc(fs,'users',uid));prof=sn.exists()?sn.data():null}
    }catch(e){prof=null}
    signingUp=null;
    if(!prof){roleChooser();return}
    enter(prof);
  });
}
