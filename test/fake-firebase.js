// In-memory stand-ins for Firebase Auth and Firestore, used only by the tests.
const err=c=>Object.assign(new Error(c),{code:c});
const later=f=>setTimeout(f,0);
/* Auth */
export const accounts=new Map();export const mailLog=[];
let current=null;const listeners=new Set();
const emit=()=>listeners.forEach(f=>f(current));
export const onAuthStateChanged=(_a,cb)=>{listeners.add(cb);later(()=>cb(current));return()=>listeners.delete(cb)};
export const createUserWithEmailAndPassword=async(_a,email,pw)=>{
  if(!/^\S+@\S+\.\S+$/.test(email))throw err('auth/invalid-email');
  if(pw.length<6)throw err('auth/weak-password');
  if(accounts.has(email))throw err('auth/email-already-in-use');
  const user={uid:'uid_'+(accounts.size+1),email,emailVerified:false};
  accounts.set(email,{user,pw});current=user;later(emit);return{user};
};
export const signInWithEmailAndPassword=async(_a,email,pw)=>{
  const a=accounts.get(email);if(!a||a.pw!==pw)throw err('auth/invalid-credential');
  current=a.user;later(emit);return{user:a.user};
};
export const signOut=async()=>{current=null;later(emit)};
export const sendEmailVerification=async u=>{mailLog.push('verify:'+u.email)};
export const sendPasswordResetEmail=async(_a,e)=>{mailLog.push('reset:'+e)};
/* Firestore */
export const store=new Map();const subs=new Set();
const notify=()=>later(()=>subs.forEach(f=>f()));
export const doc=(_f,...p)=>({path:p.join('/')});
export const collection=(_f,...p)=>({col:p.join('/')});
export const where=(f,op,v)=>({f,op,v});
export const query=(c,...w)=>({...c,w});
const inCol=(c,p)=>p.startsWith(c+'/')&&!p.slice(c.length+1).includes('/');
const match=(d,w)=>w.every(x=>x.op==='=='?d[x.f]===x.v:d[x.f]>=x.v);
export const onSnapshot=(q,ok)=>{
  const run=()=>ok({docs:[...store].filter(([p,d])=>inCol(q.col,p)&&match(d,q.w||[])).map(([p,d])=>({id:p.split('/').pop(),data:()=>structuredClone(d)}))});
  subs.add(run);later(run);return()=>subs.delete(run);
};
export const setDoc=async(r,d)=>{store.set(r.path,structuredClone(d));notify()};
export const updateDoc=async(r,d)=>{if(!store.has(r.path))throw err('not-found');store.set(r.path,{...store.get(r.path),...d});notify()};
export const deleteDoc=async r=>{store.delete(r.path);notify()};
export const getDoc=async r=>({exists:()=>store.has(r.path),data:()=>structuredClone(store.get(r.path))});
export const writeBatch=()=>{const ops=[];return{
  set:(r,d)=>ops.push(['set',r,d]),update:(r,d)=>ops.push(['update',r,d]),delete:r=>ops.push(['delete',r]),
  commit:async()=>{ // like the rules: creating a slot that already exists is refused, and nothing is saved
    if(ops.some(([k,r])=>k==='set'&&r.path.startsWith('slots/')&&store.has(r.path)))throw err('permission-denied');
    for(const[k,r,d]of ops){k==='set'?store.set(r.path,structuredClone(d)):k==='update'?store.set(r.path,{...store.get(r.path),...d}):store.delete(r.path)}
    notify();}}};
