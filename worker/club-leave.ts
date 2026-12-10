import type { Actor, Env } from './env';
import { all,auditAfterChange,body,cycle,fail,json,one,q,snapshot,string,studentMember,transact,writable,type Db } from './club-store';
import type { Cycle } from '../shared/domain';
import { getClass,publishClass } from './club-classes';

interface LeaveRequest {
  id:string;classId:string|null;leaveDate:string|null;memberId:string;kind:string;reason:string;
  status:'pending'|'approved'|'rejected'|'withdrawn';source:'student'|'admin';createdAt:number;decidedAt:number|null;decisionNote:string;
}
const kinds=['official_leave','sick_leave','personal_leave'];
// Macau calendar date (UTC+8, no daylight saving) of a timestamp.
export const macauDate=(time:number)=>new Date(time+8*3600_000).toISOString().slice(0,10);
// Leave by date that is still without a class once its day has passed is void.
// The first bound value is today's Macau date.
const statusSql="CASE WHEN r.class_id IS NULL AND r.leave_date<? AND r.status IN ('pending','approved') THEN 'void' ELSE r.status END";
const listSql=`SELECT r.id,r.class_id,r.leave_date,r.member_id,m.name member_name,m.student_id,m.class_name,c.title class_title,
  COALESCE(c.date,r.leave_date) class_date,c.status class_status,r.kind,r.reason,${statusSql} status,r.source,r.created_at,r.decided_at,r.decision_note
  FROM leave_requests r LEFT JOIN classes c ON c.id=r.class_id JOIN members m ON m.id=r.member_id`;
// Requests in a cycle: those whose class is in it, plus, for the cycle in progress,
// those still waiting for their class.
const inCycle='(c.cycle_id=? OR (r.class_id IS NULL AND ?=1))';
export function leaveList<T>(db:Db,config:Cycle,where:string,...values:unknown[]) {
  return all<T>(db,`${listSql} WHERE ${inCycle}${where}`,macauDate(Date.now()),config.id,config.status==='active' ? 1:0,...values);
}
const byId=(db:Db,id:string)=>one(db,`${listSql} WHERE r.id=?`,macauDate(Date.now()),id);

function leaveKind(value:unknown) {
  const kind=string(value,'假別',40);
  if(!kinds.includes(kind)) fail('假別不正確。'); return kind;
}
// A Friday from today until the end of June of the current school year.
function leaveDate(value:unknown,now:number) {
  const date=string(value,'請假日期',10),today=macauDate(now);
  const day=new Date(`${date}T00:00:00Z`);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(day.getTime()) || day.toISOString().slice(0,10)!==date) fail('請假日期格式不正確。');
  if(day.getUTCDay()!==5) fail('請假日期必須是星期五。');
  const year=Number(today.slice(0,4)),end=`${Number(today.slice(5,7))>=7 ? year+1:year}-07-01`;
  if(date<today || date>=end) fail(`請假日期必須在今天至 ${end.slice(0,4)} 年 6 月底之間。`);
  return date;
}
async function leaveClass(db:Db,classId:unknown,member:{joinedAt:number}) {
  const item=await getClass(db,string(classId,'課次編號',100));
  writable(await cycle(db,item.cycleId));
  if(item.status==='cancelled') fail('課次已取消，不需請假。',409);
  if(member.joinedAt>item.lateAt) fail('不能為加入前的課次請假。',409);
  return item;
}
// The first class published for a date in the cycle in progress.
const classOnDate=`(SELECT c.id FROM classes c JOIN cycles y ON y.id=c.cycle_id
  WHERE c.date=? AND c.status<>'cancelled' AND y.status='active' ORDER BY c.opens_at LIMIT 1)`;
// Writes approved leave into attendance. Gated on the audit row written earlier in the
// same batch, so nothing changes when the leave row itself did not change.
function applyLeave(db:Db,actor:Actor,item:{id:string;cycleId:string},memberId:string,kind:string,note:string,why:string,now:number,changeId:string) {
  return [q(db,`INSERT INTO attendance(class_id,member_id,status,shared,note,checked_in_at,updated_at,actor_id,reason)
      SELECT ?,?,?,0,?,NULL,?,?,? WHERE EXISTS(SELECT 1 FROM club_audit WHERE id=?)
      ON CONFLICT(class_id,member_id) DO UPDATE SET status=excluded.status,note=excluded.note,updated_at=excluded.updated_at,actor_id=excluded.actor_id,reason=excluded.reason`,
      item.id,memberId,kind,note,now,actor.id,why,changeId),
    publishClass(db,item.id,actor,why,now),
    snapshot(db,{id:crypto.randomUUID(),cycleId:item.cycleId,classId:item.id,kind:'class',actorId:actor.id,now,cutoff:now,
      condition:"EXISTS(SELECT 1 FROM classes WHERE id=? AND status='closed') AND EXISTS(SELECT 1 FROM club_audit WHERE id=?)",conditionValues:[item.id,changeId]})];
}

export async function studentLeave(request:Request,env:Env,actor:Actor,path:string):Promise<Response|null> {
  const db=env.DB;
  if(actor.role!=='member') fail('只有學生可以申請請假。',403);
  if(path==='/api/leave' && request.method==='GET') {
    const config=await cycle(db,new URL(request.url).searchParams.get('cycleId'));
    return json({requests:await leaveList(db,config,' AND r.member_id=? ORDER BY r.created_at DESC',actor.id)});
  }
  if(path==='/api/leave' && request.method==='POST') {
    const data=await body(request),member=await studentMember(db,actor.id),kind=leaveKind(data.kind),why=string(data.reason,'請假理由',1000);
    const id=crypto.randomUUID(),now=Date.now();
    if(data.classId===undefined) {
      // Leave for a Friday whose class may not be published yet; attaches to that class if it is.
      const date=leaveDate(data.date,now); writable(await cycle(db));
      const result=await q(db,`INSERT INTO leave_requests(id,class_id,leave_date,member_id,kind,reason,created_at)
        VALUES(?,${classOnDate},?,?,?,?,?) ON CONFLICT DO NOTHING`,id,date,date,member.id,kind,why,now).run();
      if(result.meta.changes===0) fail('這一天已有待審核或已批准的請假。',409);
      return json({request:await byId(db,id)},201);
    }
    const item=await leaveClass(db,data.classId,member);
    if(macauDate(now)>item.date) fail('課後補請假須在上課當天提交。',409);
    const result=await q(db,'INSERT INTO leave_requests(id,class_id,member_id,kind,reason,created_at) VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING',
      id,item.id,member.id,kind,why,now).run();
    if(result.meta.changes===0) fail('這節課已有待審核的請假申請。',409);
    return json({request:await byId(db,id)},201);
  }
  const withdraw=path.match(/^\/api\/leave\/([^/]+)\/withdraw$/);
  if(withdraw && request.method==='POST') {
    const result=await q(db,`UPDATE leave_requests SET status='withdrawn',decided_at=? WHERE id=? AND member_id=? AND status='pending'
      AND NOT (class_id IS NULL AND leave_date<?)`,Date.now(),withdraw[1],actor.id,macauDate(Date.now())).run();
    if(result.meta.changes===0) fail('找不到可撤回的請假申請。',404);
    return json({ok:true});
  }
  return null;
}

export async function adminLeave(request:Request,env:Env,actor:Actor,path:string):Promise<Response|null> {
  const db=env.DB;
  if(path==='/api/admin/leave' && request.method==='GET') {
    const config=await cycle(db,new URL(request.url).searchParams.get('cycleId'));
    const requests=await leaveList<{status:string}>(db,config,' ORDER BY r.created_at DESC');
    return json({requests:[...requests.filter(item=>item.status==='pending'),...requests.filter(item=>item.status!=='pending')]});
  }
  if(path==='/api/admin/leave' && request.method==='POST') {
    const data=await body(request),member=await studentMember(db,data.memberId),kind=leaveKind(data.kind),note=string(data.note,'請假說明',1000,true);
    const id=crypto.randomUUID(),changeId=crypto.randomUUID(),now=Date.now(),why='管理員登記請假';
    let date:string|null=null,item:{id:string;cycleId:string}|null=null;
    if(data.classId===undefined) {
      date=leaveDate(data.date,now);
      const found=await one<{id:string}>(db,`SELECT ${classOnDate} id`,date);
      if(found?.id) item=await leaveClass(db,found.id,member);
    } else item=await leaveClass(db,data.classId,member);
    if(!item) {
      // No class yet: recorded as approved and applied when the class is published.
      const config=await cycle(db);
      await transact(db,[q(db,`INSERT INTO leave_requests(id,class_id,leave_date,member_id,kind,reason,status,source,created_at,decided_at,decided_by)
          SELECT ?,NULL,?,?,?,?,'approved','admin',?,?,? WHERE ${classOnDate} IS NULL ON CONFLICT DO NOTHING`,
          id,date,member.id,kind,note,now,now,actor.id,date),
        auditAfterChange(db,actor,config.id,'leave.create',id,why,now,changeId)]);
      const created=await byId(db,id);
      if(!created) fail('此學生這一天已有待審核或已批准的請假，或課堂剛剛公布，請刷新後再試。',409);
      return json({request:created},201);
    }
    await transact(db,[q(db,`INSERT INTO leave_requests(id,class_id,leave_date,member_id,kind,reason,status,source,created_at,decided_at,decided_by)
        SELECT ?,?,?,?,?,?,'approved','admin',?,?,? WHERE NOT EXISTS(SELECT 1 FROM leave_requests WHERE class_id=? AND member_id=? AND status='pending')
        ON CONFLICT DO NOTHING`,
        id,item.id,date,member.id,kind,note,now,now,actor.id,item.id,member.id),
      auditAfterChange(db,actor,item.cycleId,'leave.create',id,why,now,changeId),
      ...applyLeave(db,actor,item,member.id,kind,note,why,now,changeId)]);
    const created=await byId(db,id);
    if(!created) fail('此學生已有待審核的請假申請，請直接審核該申請。',409);
    return json({request:created},201);
  }
  const decision=path.match(/^\/api\/admin\/leave\/([^/]+)\/decision$/);
  if(decision && request.method==='POST') {
    const data=await body(request);
    if(typeof data.approve!=='boolean') fail('請指定批准或駁回。');
    const approve=data.approve,note=string(data.note,'審核說明',1000,approve);
    const leave=await one<LeaveRequest>(db,'SELECT * FROM leave_requests WHERE id=?',decision[1]);
    if(!leave) fail('找不到請假申請。',404);
    if(leave.status!=='pending') fail('這筆申請已處理。',409);
    const now=Date.now(),today=macauDate(now),changeId=crypto.randomUUID(),why=note || '批准請假申請';
    const update=(extra:string,...values:unknown[])=>q(db,`UPDATE leave_requests SET status=?,decided_at=?,decided_by=?,decision_note=?
      WHERE id=? AND status='pending'${extra}`,approve ? 'approved':'rejected',now,actor.id,note,leave.id,...values);
    if(leave.classId===null) {
      // Still waiting for its class: only the decision is stored; publishing the class applies it.
      if(leave.leaveDate!==null && leave.leaveDate<today) fail('這筆請假已作廢：當天沒有課堂。',409);
      const config=await cycle(db);
      const result=await transact(db,[update(' AND class_id IS NULL AND leave_date>=?',today),
        auditAfterChange(db,actor,config.id,approve ? 'leave.approve':'leave.reject',leave.id,why,now,changeId)]);
      if(result[0].meta.changes===0) fail('這筆申請剛有變動，請刷新後再審核。',409);
      return json({request:await byId(db,leave.id)});
    }
    const item=await getClass(db,leave.classId); writable(await cycle(db,item.cycleId));
    const result=await transact(db,[update(' AND class_id=?',item.id),
      auditAfterChange(db,actor,item.cycleId,approve ? 'leave.approve':'leave.reject',leave.id,why,now,changeId),
      ...(approve ? applyLeave(db,actor,item,leave.memberId,leave.kind,leave.reason,why,now,changeId):[])]);
    if(result[0].meta.changes===0) fail('這筆申請已處理。',409);
    return json({request:await byId(db,leave.id)});
  }
  return null;
}
