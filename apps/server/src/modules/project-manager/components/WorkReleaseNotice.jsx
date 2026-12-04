// @req FR-085 — held work explains safe predecessors before a status attempt.
// @spec ADR-035, NFR-008
// @tested tests/e2e/pipeline-release-holds.spec.js
'use client'
import {createContext,useContext,useEffect,useMemo,useState,useCallback} from 'react'
import {api,useFetch} from './useApi'
// A page that renders many work-status controls reads their release state in ONE
// scoped list request (`/api/work?release=1`, same service and viewer scope as
// the per-item read) and shares it here, instead of every control issuing its own
// full-graph `GET /api/work/:id` on mount. An id the batch does not contain
// (truncated list, out of list scope, failed batch) still falls back to the
// per-item read, so authorization and scope behaviour are unchanged.
export const WorkReleaseBatchContext=createContext(null)
export function releaseBatchById(items) {
 const byId={}
 for(const item of items||[])if(item?.id&&item.release!==undefined)byId[item.id]=item.release
 return byId
}
export function useWorkReleaseBatch(path) {
 const fetched=useFetch(path)
 const byId=useMemo(()=>releaseBatchById(fetched.data?.items),[fetched.data])
 return useMemo(()=>({byId,loading:!!path&&fetched.loading,error:fetched.error}),[byId,path,fetched.loading,fetched.error])
}
export function useBatchedWorkRelease(id,initialRelease) {
 const batch=useContext(WorkReleaseBatchContext)
 if(!batch||initialRelease!==undefined)return {batched:false,state:null}
 if(batch.loading)return {batched:true,state:{loading:true,release:null,error:null}}
 if(batch.byId[id]!==undefined)return {batched:true,state:{loading:false,release:batch.byId[id],error:null}}
 return {batched:false,state:null}
}
export function workReleaseError(error) {
 if(error?.message==='RELEASE_HELD')return 'การปล่อยงานถูกพักไว้ ตรวจหลักฐานการส่งต่อก่อนเริ่มหรือปิดงาน'
 if(error?.message==='SCOPE_UNAVAILABLE')return 'งานนี้หรือหลักฐานการส่งต่อไม่อยู่ในขอบเขตที่คุณเข้าถึงได้'
 return error?.message || 'บันทึกไม่สำเร็จ'
}
export function useWorkRelease(id) {
 const [generation,setGeneration]=useState(0)
 const [result,setResult]=useState({id:null,loading:false,release:null,error:null})
 useEffect(()=>{
  let current=true
  if(!id){setResult({id:null,loading:false,release:null,error:null});return()=>{current=false}}
  setResult({id,loading:true,release:null,error:null})
  api(`/api/work/${id}`).then(release=>{if(current)setResult({id,loading:false,release,error:null})},error=>{if(current)setResult({id,loading:false,release:null,error:error.message})})
  return()=>{current=false}
 },[id,generation])
 const reload=useCallback(()=>setGeneration(value=>value+1),[])
 return {...(result.id===id?result:{loading:!!id,release:null,error:null}),reload}
}
export default function WorkReleaseNotice({release,loading=false,error=null,onReload}) {
 if(loading)return <span className="block text-xs text-muted" role="status">กำลังตรวจการปล่อยงาน…</span>
 if(error)return <span className="block text-xs" role="alert" style={{color:'var(--danger)'}}>ยังตรวจการปล่อยงานไม่ได้ {onReload&&<button type="button" className="btn" onClick={onReload}>โหลดใหม่</button>}</span>
 if(!release?.held)return null
 return <span className="mt-2 block rounded-lg p-2 text-xs" style={{background:'var(--warning-bg)',color:'var(--text)'}}>
  <strong>พักการปล่อยงาน</strong>
  {release.restricted?<span className="block">รอหลักฐานการส่งต่อที่จำกัดสิทธิ์</span>:release.blockers.map(blocker=><span className="block" key={blocker.dependencyId}>
   รอ <a className="underline" href={blocker.predecessor.href}>{blocker.predecessor.label}</a>{blocker.reason==='EVIDENCE_UNAVAILABLE'?' — ยังไม่มีหลักฐาน':''}
  </span>)}
  {release.truncated&&<span className="block">ยังมีการส่งต่ออื่นที่ถูกพักไว้ เปิดหน้าความเชื่อมโยงเพื่อดู</span>}
  {onReload&&<button type="button" className="btn mt-1" onClick={onReload}>โหลดใหม่</button>}
 </span>
}
