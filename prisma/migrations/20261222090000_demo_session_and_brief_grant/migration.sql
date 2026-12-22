ALTER TABLE sessions ALTER COLUMN expires_at DROP NOT NULL;
ALTER TABLE assessment_results
 ADD COLUMN brief_grant_hash TEXT,
 ADD COLUMN brief_grant_expires_at TIMESTAMPTZ(6),
 ADD COLUMN brief_grant_binding TEXT;
UPDATE sessions AS s
 SET expires_at = NULL
 FROM users AS u
 WHERE s.user_id = u.id AND u.is_demo AND s.revoked_at IS NULL AND s.expires_at > CURRENT_TIMESTAMP;
