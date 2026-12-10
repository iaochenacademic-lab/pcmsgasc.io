-- Leave may be requested for a Friday before its class is published: such a request
-- has leave_date and no class_id until a class on that date is created, which attaches
-- it (and records approved leave). A request still without a class after its date
-- has passed is reported as void; it is never stored as such.
-- SQLite cannot drop NOT NULL in place, so the table is copied, dropped and rebuilt
-- under its own name; no other table references it.
CREATE TABLE leave_requests_backup AS SELECT * FROM leave_requests;
DROP TABLE leave_requests;
CREATE TABLE leave_requests (
  id TEXT PRIMARY KEY,
  class_id TEXT REFERENCES classes(id),
  leave_date TEXT,
  member_id TEXT NOT NULL REFERENCES members(id),
  kind TEXT NOT NULL CHECK(kind IN ('official_leave','sick_leave','personal_leave')),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','withdrawn')),
  source TEXT NOT NULL DEFAULT 'student' CHECK(source IN ('student','admin')),
  created_at INTEGER NOT NULL,
  decided_at INTEGER,
  decided_by TEXT REFERENCES members(id),
  decision_note TEXT NOT NULL DEFAULT '',
  CHECK(class_id IS NOT NULL OR leave_date IS NOT NULL)
);
INSERT INTO leave_requests(id,class_id,leave_date,member_id,kind,reason,status,source,created_at,decided_at,decided_by,decision_note)
  SELECT id,class_id,NULL,member_id,kind,reason,status,source,created_at,decided_at,decided_by,decision_note FROM leave_requests_backup;
DROP TABLE leave_requests_backup;
CREATE UNIQUE INDEX leave_one_pending ON leave_requests(class_id,member_id) WHERE status='pending';
CREATE UNIQUE INDEX leave_one_per_date ON leave_requests(leave_date,member_id) WHERE leave_date IS NOT NULL AND status IN ('pending','approved');
CREATE INDEX leave_by_member ON leave_requests(member_id,created_at);
CREATE INDEX leave_by_date ON leave_requests(leave_date) WHERE class_id IS NULL;
