import Dexie, { type EntityTable, type Table } from 'dexie'
import type { Backup, LocalBoard, LocalDocument, LocalFolder, LocalPage, LocalPageDoc } from './models'

export class WorkspaceDB extends Dexie {
  documents!:EntityTable<LocalDocument,'id'>
  boards!:EntityTable<LocalBoard,'id'>
  folders!:EntityTable<LocalFolder,'id'>
  pages!:EntityTable<LocalPage,'id'>
  pageDocs!:Table<LocalPageDoc,[string,string]>
  constructor(name='my-space') {
    super(name)
    this.version(2).stores({ documents:'id,updatedAt,title,folderId',boards:'id,updatedAt,title',folders:'id,updatedAt,title' }).upgrade(() => {}) // Dexie upgrade for new fields and tables
    // Version 3 briefly stored meeting audio files; version 4 removes those tables and their data.
    this.version(3).stores({ recordings:'id,docId,startedAt',recordingChunks:'[recordingId+seq],recordingId' })
    this.version(4).stores({ recordings:null,recordingChunks:null })
    // Version 5: embedded pages. `pages` are uploaded HTML or links; `pageDocs` is each HTML page's own small database.
    this.version(5).stores({ pages:'id,updatedAt,title',pageDocs:'[pageId+path],pageId' })
  }
}
export const db = new WorkspaceDB()
export async function exportBackup():Promise<Backup>{ return {format:'my-space-backup',version:1,exportedAt:new Date().toISOString(),documents:await db.documents.toArray(),boards:await db.boards.toArray(),folders:await db.folders.toArray(),pages:await db.pages.toArray(),pageDocs:await db.pageDocs.toArray()} }
const validItem=(v:unknown)=>{ const i=v as {id?:unknown;title?:unknown;updatedAt?:unknown}|null; return !!i&&typeof i==='object'&&typeof i.id==='string'&&typeof i.title==='string'&&typeof i.updatedAt==='string' }
const validPage=(v:unknown)=>{ const p=v as Partial<LocalPage>|null; return validItem(v)&&(p?.kind==='html'?typeof p.html==='string':p?.kind==='link'&&typeof p.url==='string') }
const validPageDoc=(v:unknown)=>{ const d=v as Partial<LocalPageDoc>|null; return !!d&&typeof d.pageId==='string'&&typeof d.path==='string'&&!!d.data&&typeof d.data==='object'&&!Array.isArray(d.data) }
export function parseBackup(value:unknown):Backup { if(!value||typeof value!=='object'||(value as Partial<Backup>).format!=='my-space-backup')throw new Error('This file is not a My Space backup.');const data=value as Partial<Backup>;if(data.version!==1||!Array.isArray(data.documents)||!Array.isArray(data.boards))throw new Error('Unsupported or damaged backup file.');if(!data.documents.every(d=>validItem(d)&&!!d.content&&typeof d.content==='object')||!data.boards.every(validItem)||(data.folders&&!data.folders.every(validItem))||(data.pages&&!(Array.isArray(data.pages)&&data.pages.every(validPage)))||(data.pageDocs&&!(Array.isArray(data.pageDocs)&&data.pageDocs.every(validPageDoc))))throw new Error('This backup is damaged. Nothing was imported.');return {...data,documents:data.documents.map(withValidParent)} as Backup }
// Backups made before nested pages have no `parentId`; a malformed one is dropped so the page imports as top-level.
const withValidParent=(d:LocalDocument):LocalDocument=>{ if(d.parentId===undefined||(typeof d.parentId==='string'&&d.parentId!==d.id))return d;const {parentId:_drop,...rest}=d;void _drop;return rest }

export type ImportResult = { added:number; updated:number; keptAsCopy:number }

/**
 * Restores a backup without destroying newer work: when an item already exists
 * locally with a newer edit, the local one is kept and the backup's version is
 * added beside it as a "(from backup)" copy.
 */
export async function importBackup(data:Backup, database:WorkspaceDB=db):Promise<ImportResult>{
  const result:ImportResult={added:0,updated:0,keptAsCopy:0}
  const merge=async<T extends LocalDocument|LocalBoard|LocalFolder>(table:EntityTable<T,'id'>,items:T[])=>{
    for(const item of items){
      const local=await table.get(item.id as never)
      if(!local){result.added++;await table.put(item);continue}
      if(Date.parse(local.updatedAt)<=Date.parse(item.updatedAt)){result.updated++;await table.put(item);continue}
      result.keptAsCopy++
      await table.put({...item,id:crypto.randomUUID(),title:`${item.title} (from backup)`})
    }
  }
  // A page and its own little database travel together; a kept-as-copy page gets its documents under the new id.
  const mergePages=async()=>{
    for(const page of data.pages??[]){
      const docs=(data.pageDocs??[]).filter(d=>d.pageId===page.id)
      const local=await database.pages.get(page.id)
      if(!local||Date.parse(local.updatedAt)<=Date.parse(page.updatedAt)){
        if(local)result.updated++;else result.added++
        await database.pages.put(page);await database.pageDocs.bulkPut(docs);continue
      }
      result.keptAsCopy++
      const id=crypto.randomUUID()
      await database.pages.put({...page,id,title:`${page.title} (from backup)`})
      await database.pageDocs.bulkPut(docs.map(d=>({...d,pageId:id})))
    }
  }
  await database.transaction('rw',[database.documents,database.boards,database.folders,database.pages,database.pageDocs],async()=>{
    await merge(database.documents,data.documents)
    await merge(database.boards,data.boards)
    if (data.folders) await merge(database.folders,data.folders)
    await mergePages()
  })
  return result
}
export function isQuotaError(error:unknown){ return error instanceof DOMException && (error.name==='QuotaExceededError'||error.name==='NS_ERROR_DOM_QUOTA_REACHED') }
