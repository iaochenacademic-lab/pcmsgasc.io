-- School Google sign-in: members are matched by their school email on first
-- sign-in, then bound to Google's permanent account ID (sub).
ALTER TABLE members ADD COLUMN email TEXT;
ALTER TABLE members ADD COLUMN google_sub TEXT;
CREATE UNIQUE INDEX members_email ON members(email);
CREATE UNIQUE INDEX members_google_sub ON members(google_sub);

-- School emails derive from student IDs: s12345678 -> 1234567-8@g.puiching.edu.mo.
-- Only student accounts with exactly that ID shape are filled; others stay NULL.
UPDATE members
SET email = lower(substr(student_id, 2, 7) || '-' || substr(student_id, 9, 1) || '@g.puiching.edu.mo')
WHERE role = 'member' AND email IS NULL
  AND lower(student_id) GLOB 's[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9a-z]';

-- Students sign in only with school Google: remove every student password
-- (the marker is not a bcrypt hash and never matches), clear the first-login
-- gate and end their existing sessions. Administrators keep their passwords.
UPDATE members
SET password_hash = '!google-only', must_change_password = 0, failure_count = 0, locked_until = 0,
    session_version = session_version + 1, auth_revision = auth_revision + 1
WHERE role = 'member';
DELETE FROM auth_sessions WHERE member_id IN (SELECT id FROM members WHERE role = 'member');

-- SQLite cannot alter a CHECK constraint: rebuild account_audit with the new
-- actions (backup -> drop -> recreate under the same name -> copy back).
CREATE TABLE account_audit_backup AS SELECT * FROM account_audit;
DROP TABLE account_audit;
CREATE TABLE account_audit (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL REFERENCES members(id),
  target_id TEXT NOT NULL REFERENCES members(id),
  action TEXT NOT NULL CHECK(action IN ('create', 'update', 'reset_password', 'change_password', 'google_link', 'google_unlink')),
  created_at INTEGER NOT NULL
);
INSERT INTO account_audit (id, actor_id, target_id, action, created_at)
  SELECT id, actor_id, target_id, action, created_at FROM account_audit_backup;
DROP TABLE account_audit_backup;
