import {beforeEach,expect,it,vi} from 'vitest';
vi.mock('@clerk/clerk-sdk-node',()=>({createClerkClient:()=>({verifyToken:async()=>({sub:'test-user',role:'citizen'})})}));
vi.mock('../api/_lib/abuseGuard.js',()=>({createRateLimiter:()=>()=>true,clientKey:()=> 'fixture'}));
import handler from '../api/_lib/handlers/civic-draft-sync.js';
import {getProductionCivicDraftSyncStore} from '../api/_lib/civicDraftSyncStore.js';
import {createCivicDraftSyncClient} from '../src/services/civicDraftSyncClient.js';
beforeEach(()=>getProductionCivicDraftSyncStore().clear());
async function request(body,path='') {const res={statusCode:0,headers:{},setHeader(k,v){this.headers[k]=v;},status(s){this.statusCode=s;return this;},end(s){this.body=JSON.parse(s);}};await handler({method:'POST',url:'/api/civic-draft-sync'+path,headers:{authorization:'Bearer fake-local-token'},body},res);return res;}
const base={draftId:'example',entityType:'saved_note',payload:{title:'draft'},baseRevision:0,idempotencyKey:'create'};
it('validates revisions and screens PII before writes',async()=>{expect((await request({...base,baseRevision:'0'})).statusCode).toBe(400);expect((await request({...base,payload:{phone:'9876543210'}})).statusCode).toBe(400);expect(getProductionCivicDraftSyncStore().size).toBe(0);});
it('routes a real stale write through resolution and retry',async()=>{expect((await request(base)).statusCode).toBe(201);const conflict=await request({...base,idempotencyKey:'stale',payload:{title:'local'}});expect(conflict.statusCode).toBe(409);const body={draftId:'example',baseRevision:1,conflictId:conflict.body.conflict.conflictId,strategy:'KEEP_LOCAL',idempotencyKey:'resolve'};const result=await request(body,'/resolve');expect(result.body.revision).toBe(2);expect((await request(body,'/resolve')).body.revision).toBe(2);});
it('client sends explicit preconditions and surfaces conflict without blind retry',async()=>{const fetchImpl=vi.fn().mockResolvedValue({ok:false,status:409,json:async()=>({error:'stale',conflict:{serverRevision:2}})});const client=createCivicDraftSyncClient({fetchImpl,getToken:async()=> 'fixture'});await expect(client.upsert(base,1,'attempt')).rejects.toMatchObject({status:409,conflict:{serverRevision:2}});expect(fetchImpl).toHaveBeenCalledTimes(1);expect(JSON.parse(fetchImpl.mock.calls[0][1].body).baseRevision).toBe(1);});
