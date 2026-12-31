import {describe,it,expect,vi,beforeAll} from 'vitest';
import fs from 'node:fs';
import * as fake from './fake-firebase.js';

vi.mock('firebase/auth',()=>import('./fake-firebase.js'));
vi.mock('firebase/firestore',()=>import('./fake-firebase.js'));
vi.mock('../src/firebase.js',()=>({auth:{},fs:{},isConfigured:true}));

const wait=(ms=40)=>new Promise(r=>setTimeout(r,ms));
const $=s=>document.querySelector(s);
const text=()=>document.body.textContent;
const btn=t=>[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===t);
const byLabel=l=>document.querySelector(`[aria-label="${l}"]`);
const set=(el,v)=>{el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))};
const click=async t=>{const b=typeof t==='string'?btn(t):t;if(!b)throw new Error('no button: '+t);b.click();await wait()};
const toastText=()=>[...document.querySelectorAll('.toast')].map(t=>t.textContent).join(' | ');
const tomorrow=()=>{const d=new Date(Date.now()+864e5);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};

async function register(name,type,email,pw){
  await click('New here? Register');
  set(byLabel('Full name'),name);set(byLabel('Account type'),type);set(byLabel('Email'),email);set(byLabel('Password'),pw);
  await click('Create account');await wait(80);
}
async function signIn(email,pw){
  set(byLabel('Email'),email);set(byLabel('Password'),pw);await click('Sign in');await wait(80);
}

beforeAll(async()=>{
  const html=fs.readFileSync('index.html','utf8');
  document.body.innerHTML=html.match(/<body>([\s\S]*)<\/body>/)[1].replace(/<script[\s\S]*?<\/script>/,'');
  await import('../src/main.js');await wait(80);
});

describe('accounts and booking flow',()=>{
  it('shows the sign-in screen to a signed-out visitor',()=>{
    expect(text()).toContain('Welcome back');expect($('[aria-label="Password"]')).toBeTruthy();
  });
  it('rejects bad input before contacting the server',async()=>{
    set(byLabel('Email'),'not-an-email');set(byLabel('Password'),'secret1');await click('Sign in');
    expect(toastText()).toContain('valid email');
  });
  it('registers a barber with the email as user ID',async()=>{
    await register('Ravi Kumar','barber','  Ravi@Shop.com ','secret1');
    const prof=fake.store.get('users/uid_1');
    expect(prof).toMatchObject({email:'ravi@shop.com',role:'barber',name:'Ravi Kumar'});
    expect(fake.mailLog).toContain('verify:ravi@shop.com');
    expect(text()).toContain('ravi@shop.com · Barber');expect(text()).toContain('Register as a barber');
  });
  it('lets the barber save a profile and add a coupon',async()=>{
    const inputs=[...document.querySelectorAll('input.in')];
    set(inputs[0],'Ravi Kumar');set(inputs[1],'Ravi Salon');set(inputs[2],'Meerut');
    await click('+ Men’s Haircut');
    await click('Register');
    const b=fake.store.get('barbers/uid_1');
    expect(b).toMatchObject({email:'ravi@shop.com',salon:'Ravi Salon',newPct:10});
    set(document.querySelector('[aria-label="Coupon code"]'),'save20');set(document.querySelector('[aria-label="Percent off"]'),'20');
    await click('Add coupon');
    expect(fake.store.get('barbers/uid_1/coupons/SAVE20')).toMatchObject({pct:20,active:true});
  });
  it('signs out to the login screen',async()=>{
    await click('Sign out');await wait(80);expect(text()).toContain('Welcome back');expect(text()).not.toContain('Ravi Salon');
  });
  it('blocks a duplicate email, wrong password and weak password',async()=>{
    await register('Other','customer','ravi@shop.com','secret1');expect(toastText()).toContain('already registered');
    await click('I have an account');
    set(byLabel('Email'),'ravi@shop.com');set(byLabel('Password'),'wrongpass');await click('Sign in');expect(toastText()).toContain('Wrong email or password');
    await click('New here? Register');
    set(byLabel('Full name'),'X');set(byLabel('Email'),'x@y.com');set(byLabel('Password'),'123');await click('Create account');expect(toastText()).toContain('at least 6');
  });
  it('registers a customer and books with the new-customer discount',async()=>{
    await register('Asha','customer','asha@mail.com','secret2');
    expect(fake.store.get('users/uid_2')).toMatchObject({email:'asha@mail.com',role:'customer'});
    expect(text()).toContain('asha@mail.com · Customer');expect(text()).toContain('Ravi Salon');
    await click('Book appointment');
    document.querySelector('.svc input[type=checkbox]').click();await wait();
    set(document.querySelector('input[type=date]'),tomorrow());await wait();
    await click(document.querySelector('.slot:not([disabled])'));
    expect(text()).toContain('New customer offer');
    await click('Request appointment');
    const bk=[...fake.store].find(([p])=>p.startsWith('bookings/'))[1];
    expect(bk).toMatchObject({customerEmail:'asha@mail.com',status:'pending',subtotal:150,discount:15,price:135});
    expect([...fake.store.keys()].filter(k=>k.startsWith('slots/')).length).toBe(1);
    expect(text()).toContain('Waiting for barber');
  });
  it('shows the slot as taken to the next customer',async()=>{
    await click('Sign out');await wait(80);
    await register('Neha','customer','neha@mail.com','secret3');
    await click('Book appointment');
    document.querySelector('.svc input[type=checkbox]').click();await wait();
    set(document.querySelector('input[type=date]'),tomorrow());await wait();
    expect(document.querySelectorAll('.slot[disabled]').length).toBe(1);
    // a stale page that still offers the slot is refused by the database rule
    const key=[...fake.store.keys()].find(k=>k.startsWith('slots/'));
    const b=fake.writeBatch();b.set(fake.doc(null,key),{});
    await expect(b.commit()).rejects.toThrow();
  });
  it('lets the barber log back in, see the customer email and approve',async()=>{
    await click('Sign out');await wait(80);await click('I have an account');
    await signIn('ravi@shop.com','secret1');
    expect(text()).toContain('Pending requests (1)');expect(text()).toContain('asha@mail.com');
    await click('Approve');
    expect([...fake.store].find(([p])=>p.startsWith('bookings/'))[1].status).toBe('approved');
  });
  it('shows the customer the approved status after login',async()=>{
    await click('Sign out');await wait(80);
    await signIn('asha@mail.com','secret2');
    await click('My bookings');
    expect(text()).toContain('Approved');expect(text()).toContain('saved ₹15');
  });
  it('sends a password reset request',async()=>{
    await click('Sign out');await wait(80);
    set(byLabel('Email'),'asha@mail.com');await click('Forgot password?');
    expect(fake.mailLog).toContain('reset:asha@mail.com');
  });
});
