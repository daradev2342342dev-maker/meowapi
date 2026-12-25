import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import express from 'express';
import { once } from 'node:events';

const email = 'owner@example.invalid';
Object.assign(process.env, {
  NODE_ENV:'test', ADMIN_GOOGLE_EMAIL:email, ADDITIONAL_ADMIN_GOOGLE_EMAILS:'second@example.invalid', SUPABASE_URL:'https://test.invalid',
  SUPABASE_SECRET_KEY:'test-only', JWT_SECRET:randomUUID(), TELEGRAM_BOT_TOKEN:''
});
const {getSupabase} = await import('../src/config/supabase.js');
const {default:routes} = await import('../src/routes/authRoutes.js');
const db = getSupabase();
const admin = {id:randomUUID(),username:'storeadmin',role:'super_admin',email,auth_user_id:null,
  password_hash:null,token_version:2,is_active:true};
const id = randomUUID();
const identity = {id,email,email_confirmed_at:new Date().toISOString(),app_metadata:{provider:'google'},
  identities:[{provider:'google',identity_data:{email,email_verified:true}}]};
const accessToken = jwt.sign({sub:id,iss:'https://test.invalid/auth/v1',amr:[{method:'oauth'}]},randomUUID());
db.auth.getUser = async token => ({data:{user:token===accessToken ? identity : null},error:token!==accessToken});
db.from = table => {
  assert.equal(table,'profiles');
  const filters = [];
  let patch;
  return {
    select(){return this;},
    update(value){patch=value;return this;},
    eq(key,value){filters.push([key,value]);return this;},
    is(key,value){return this.eq(key,value);},
    ilike(key,value){return this.eq(key,value);},
    async maybeSingle(){
      if(!filters.every(([key,value])=>admin[key]===value))return {data:null};
      if(patch) Object.assign(admin,patch);
      return {data:{...admin}};
    }
  };
};
const app=express();
app.use(express.json(),routes);
const server=app.listen(0,'127.0.0.1');
await once(server,'listening');
const request=(path,body,token)=>fetch('http://127.0.0.1:'+server.address().port+path,{
  method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(token?{authorization:'Bearer '+token}:{})},
  body:body&&JSON.stringify(body)
});
try {
  assert.equal((await request('/login',{username:'storeadmin',password:'invalid'})).status,403);
  assert.equal((await request('/telegram/login',{})).status,403);
  const google=()=>request('/google',{accessToken,adminOnly:true});
  assert.equal((await request('/google',{accessToken:'invalid',adminOnly:true})).status,401);
  identity.identities[0].identity_data.email_verified=false;
  assert.equal((await google()).status,401);
  identity.identities[0].identity_data.email_verified=true;
  identity.email=identity.identities[0].identity_data.email='other@example.invalid';
  assert.equal((await google()).status,403);
  assert.equal(admin.auth_user_id,null);
  identity.email=identity.identities[0].identity_data.email=email;
  const result=await (await google()).json();
  assert.equal(result.data.user.role,'super_admin');
  assert.equal(admin.auth_user_id,id);
  assert.equal((await request('/me',null,result.data.token)).status,200);
  const old=jwt.sign({id:admin.id,token_version:2},process.env.JWT_SECRET);
  assert.equal((await request('/me',null,old)).status,401);
  assert.equal((await google()).status,200);
  admin.is_active=false;
  assert.equal((await google()).status,403);
  Object.assign(admin, {username:'second',role:'customer',email:'second@example.invalid',auth_user_id:null,is_active:true});
  identity.email=identity.identities[0].identity_data.email=admin.email;
  assert.equal((await google()).status,403);
  assert.equal(admin.auth_user_id,null);
  admin.role='admin';
  const second=await (await google()).json();
  assert.equal(second.data.user.role,'admin');
  assert.equal(admin.auth_user_id,id);
  assert.equal((await request('/me',null,second.data.token)).status,200);
  identity.email=identity.identities[0].identity_data.email='shopper@example.invalid';
  let customer;
  db.from = table => {
    assert.equal(table, 'profiles');
    return {
      select() { return this; },
      eq() { return this; },
      async maybeSingle() { return {data: customer}; },
      insert(fields) {
        assert.equal(customer, undefined);
        customer = {...fields, id:randomUUID(), is_active:true, token_version:1};
        return this;
      },
      async single() { return {data:customer}; }
    };
  };
  const shopper = () => request('/google',{accessToken,adminOnly:false,role:'admin',wallet_balance:100});
  const created = (await (await shopper()).json()).data;
  assert.equal(created.user.role, 'customer');
  assert.equal(created.user.wallet_balance, 0);
  assert.equal(created.user.auth_user_id, id);
  assert.equal((await request('/me',null,created.token)).status,200);
  customer.wallet_balance=3.25;
  assert.equal((await (await shopper()).json()).data.user.wallet_balance,3.25);
  assert.equal((await google()).status,403);
  customer.is_active=false;
  assert.equal((await shopper()).status,403);
  console.log('Google customer profile, wallet retention and admin isolation checks passed');
  console.log('Google-only dashboard access checks passed with mocked Supabase');
} finally {server.close();process.exitCode=process.exitCode||0;}

