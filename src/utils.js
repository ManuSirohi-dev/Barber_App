// Small helpers shared by the app
export const h=(t,a={},...c)=>{const e=document.createElement(t);for(const k in a){if(k==='class')e.className=a[k];else if(k==='checked'||k==='value'||k==='disabled')e[k]=a[k];else if(k.startsWith('on'))e.addEventListener(k.slice(2),a[k]);else e.setAttribute(k,a[k])}c.flat().forEach(x=>{if(x!=null&&x!==false)e.append(x)});return e};
export const toMin=s=>{const[a,b]=s.split(':').map(Number);return a*60+b};
export const fmt=m=>{const H=Math.floor(m/60),M=m%60;return((H+11)%12+1)+':'+String(M).padStart(2,'0')+' '+(H<12?'AM':'PM')};
export const pad=n=>String(n).padStart(2,'0');
export const dstr=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
export const today=()=>dstr(new Date());
export const nowMin=()=>{const d=new Date();return d.getHours()*60+d.getMinutes()};
export const money=n=>'₹'+n;
export const niceDate=s=>new Date(s+'T00:00').toLocaleDateString(undefined,{weekday:'short',day:'numeric',month:'short'});
