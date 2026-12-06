/** Explicit optimistic-concurrency transport. Callers persist returned revision/conflictId.
 * A 409 is surfaced for user review, never automatically resubmitted with a newer base.
 */
export function createCivicDraftSyncClient({fetchImpl = globalThis.fetch, getToken, baseUrl = '/api/civic-draft-sync'}) {
  async function post(path,body) {
    const token=await getToken();
    const response=await fetchImpl(baseUrl+path,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify(body)});
    const result=await response.json();
    if (!response.ok) throw Object.assign(new Error(result.error || 'Draft sync failed'),{status:response.status,conflict:result.conflict});
    return result;
  }
  return {
    upsert:(draft,baseRevision,idempotencyKey)=>post('',{...draft,baseRevision,idempotencyKey}),
    resolve:(draftId,conflict, strategy,resolvedPayload,idempotencyKey)=>post('/resolve',{draftId,baseRevision:conflict.serverRevision,conflictId:conflict.conflictId,strategy,resolvedPayload,idempotencyKey}),
  };
}
