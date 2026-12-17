import { test } from 'node:test';
import assert from 'node:assert/strict';
import axiosClient from '../src/services/axiosClient.js';
import { saveAuthSession } from '../src/services/authToken.js';
import { updateReadingProgress } from '../src/services/userFeatureService.js';

test('progress carries the exact content version and preserves the server decision at 49.99%', async () => {
  const storage=()=>{const values=new Map();return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,String(value)),removeItem:key=>values.delete(key)};};
  globalThis.localStorage=storage(); globalThis.sessionStorage=storage(); globalThis.window=undefined;
  saveAuthSession({token:`header.${Buffer.from(JSON.stringify({sub:'reader',exp:Date.now()/1000+3600})).toString('base64url')}.signature`,role:'USER'});
  let sent;
  axiosClient.defaults.adapter=async config=>{
    sent=JSON.parse(config.data);
    return {config,data:{...sent,canEvaluate:false},status:200,statusText:'OK',headers:{}};
  };
  const result=await updateReadingProgress('EPUB-1',{currentPage:3,totalPages:100,readingPercentage:49.99,contentVersion:'file-sha-v2'});
  assert.equal(sent.contentVersion,'file-sha-v2');
  assert.equal(sent.readingPercentage,49.99);
  assert.equal(result.canEvaluate,false);
  axiosClient.defaults.adapter=async config=>{
    const error=new Error('Content changed');
    error.config=config;
    error.response={status:409,data:{message:'Content changed'}};
    throw error;
  };
  assert.deepEqual(await updateReadingProgress('EPUB-1',sent),{contentChanged:true});
});
