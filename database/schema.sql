-- =====================================================================
-- Individual Assessment Report System – MySQL 8 schema
-- Military Institute of Technology
-- Run:  mysql -u root -p < schema.sql   then   mysql -u root -p iar_system < seed.sql
-- =====================================================================
CREATE DATABASE IF NOT EXISTS iar_system CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE iar_system;

SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS audit_log, reports, amendment_changes, amendments, status_history, assessment_marks,
  assessments, students, subject_courses, subjects, report_items, pen_templates, report_templates,
  settings, otp_codes, sessions, users, ranks, corps, courses, batches, semesters;
SET FOREIGN_KEY_CHECKS = 1;

-- ---------- users & security ----------
CREATE TABLE users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  login VARCHAR(60) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  role VARCHAR(10) NOT NULL,                 -- admin | coe | dcci | deo | hof
  division VARCHAR(20) NULL,                 -- Army | Navy | Air Force (HOF only)
  password_hash VARCHAR(255) NOT NULL,
  must_change_password TINYINT NOT NULL DEFAULT 1,
  mobile VARCHAR(20) NULL,
  email VARCHAR(120) NULL,
  active TINYINT NOT NULL DEFAULT 1,
  failed_attempts INT NOT NULL DEFAULT 0,
  locked_until DATETIME NULL,
  password_changed_at DATETIME NULL,
  created_at DATETIME NOT NULL
) ENGINE=InnoDB;

CREATE TABLE sessions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,       -- sha256 of bearer token; raw token never stored
  ip VARCHAR(45) NULL,
  created_at DATETIME NOT NULL,
  last_seen_at DATETIME NOT NULL,
  revoked TINYINT NOT NULL DEFAULT 0,
  FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE otp_codes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  purpose VARCHAR(120) NOT NULL,
  code_hash VARCHAR(255) NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at DATETIME NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB;

-- ---------- master data ----------
CREATE TABLE courses (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(20) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  active TINYINT NOT NULL DEFAULT 1
) ENGINE=InnoDB;

CREATE TABLE batches (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(20) NOT NULL UNIQUE,
  sort INT NOT NULL DEFAULT 0
) ENGINE=InnoDB;

CREATE TABLE semesters (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(40) NOT NULL UNIQUE,
  sort INT NOT NULL DEFAULT 0
) ENGINE=InnoDB;

CREATE TABLE ranks (
  id INT AUTO_INCREMENT PRIMARY KEY,
  service VARCHAR(20) NOT NULL,
  name VARCHAR(40) NOT NULL,
  sort INT NOT NULL DEFAULT 0,
  UNIQUE KEY uq_rank (service, name)
) ENGINE=InnoDB;

CREATE TABLE corps (
  id INT AUTO_INCREMENT PRIMARY KEY,
  service VARCHAR(20) NOT NULL,
  name VARCHAR(60) NOT NULL,
  sort INT NOT NULL DEFAULT 0,
  UNIQUE KEY uq_corps (service, name)
) ENGINE=InnoDB;

-- 15 items of Part I of the report (fixed by the report format)
CREATE TABLE report_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(20) NOT NULL UNIQUE,
  section INT NOT NULL,                      -- 1..4
  item_no VARCHAR(5) NOT NULL,               -- (a) (b) ...
  label VARCHAR(160) NOT NULL,
  kind VARCHAR(10) NOT NULL,                 -- dossier | marks
  sort INT NOT NULL
) ENGINE=InnoDB;

-- Subject master – managed by Super Admin; drives entry, results and report grades
CREATE TABLE subjects (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(30) NOT NULL UNIQUE,
  name VARCHAR(160) NOT NULL,
  report_item_id INT NOT NULL,
  semester_id INT NOT NULL,
  max_marks DECIMAL(6,1) NOT NULL,
  is_tac TINYINT NOT NULL DEFAULT 0,         -- counts towards Tac Phase marks (7.1.1 Operations)
  is_log TINYINT NOT NULL DEFAULT 0,         -- counts towards Logistics average (7.1.2 Logistics)
  active TINYINT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NULL,
  FOREIGN KEY (report_item_id) REFERENCES report_items(id),
  FOREIGN KEY (semester_id) REFERENCES semesters(id)
) ENGINE=InnoDB;

CREATE TABLE subject_courses (
  subject_id INT NOT NULL,
  course_id INT NOT NULL,
  PRIMARY KEY (subject_id, course_id),
  FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE,
  FOREIGN KEY (course_id) REFERENCES courses(id)
) ENGINE=InnoDB;

-- ---------- students & assessments ----------
CREATE TABLE students (
  id INT AUTO_INCREMENT PRIMARY KEY,
  ic_number VARCHAR(20) NOT NULL UNIQUE,     -- unique primary identifier
  service VARCHAR(20) NOT NULL,
  rank_name VARCHAR(40) NOT NULL,
  first_name VARCHAR(80) NOT NULL,
  surname VARCHAR(80) NOT NULL,
  decoration VARCHAR(60) NULL,
  corps VARCHAR(60) NOT NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NULL
) ENGINE=InnoDB;

CREATE TABLE assessments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  ref_no VARCHAR(20) NOT NULL UNIQUE,        -- AR-1001
  student_id INT NOT NULL,
  course_id INT NOT NULL,
  batch VARCHAR(20) NOT NULL,
  assessment_date DATE NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
  version INT NOT NULL DEFAULT 1,
  -- dossier inputs
  attitude VARCHAR(20) NULL, integrity VARCHAR(20) NULL, stress VARCHAR(20) NULL, critical VARCHAR(20) NULL,
  -- part II
  dissertation VARCHAR(255) NULL,
  intel CHAR(1) NULL,                        -- 7.1.3 service HQ recommendation Y/N
  instructor VARCHAR(5) NULL,                -- R / NR
  grading VARCHAR(5) NULL,
  oom INT NULL,
  fit_for VARCHAR(20) NULL,
  adverse VARCHAR(20) NULL,
  -- HOF inputs
  pen_picture TEXT NULL,
  trg CHAR(1) NULL, adm CHAR(1) NULL, wks CHAR(1) NULL,
  -- frozen subject list once final marks are submitted
  subject_snapshot TEXT NULL,
  created_by INT NOT NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  submitted_at DATETIME NULL,
  approved_by INT NULL,
  approved_at DATETIME NULL,
  UNIQUE KEY uq_student_course (student_id, course_id, batch),
  KEY ix_status (status),
  FOREIGN KEY (student_id) REFERENCES students(id),
  FOREIGN KEY (course_id) REFERENCES courses(id),
  FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE assessment_marks (
  assessment_id INT NOT NULL,
  subject_id INT NOT NULL,
  marks DECIMAL(6,1) NOT NULL,
  entered_by INT NOT NULL,
  entered_at DATETIME NOT NULL,
  PRIMARY KEY (assessment_id, subject_id),
  FOREIGN KEY (assessment_id) REFERENCES assessments(id) ON DELETE CASCADE,
  FOREIGN KEY (subject_id) REFERENCES subjects(id)
) ENGINE=InnoDB;

CREATE TABLE status_history (
  id INT AUTO_INCREMENT PRIMARY KEY,
  assessment_id INT NOT NULL,
  status VARCHAR(20) NOT NULL,
  user_id INT NOT NULL,
  remarks VARCHAR(500) NULL,
  created_at DATETIME NOT NULL,
  FOREIGN KEY (assessment_id) REFERENCES assessments(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE amendments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  assessment_id INT NOT NULL,
  requested_by INT NOT NULL,
  reason VARCHAR(500) NOT NULL,
  payload TEXT NOT NULL,                     -- JSON of the full revised data
  prev_status VARCHAR(20) NOT NULL,
  state VARCHAR(10) NOT NULL DEFAULT 'Pending',  -- Pending | Approved | Rejected
  decided_by INT NULL,
  decided_at DATETIME NULL,
  decision_remarks VARCHAR(500) NULL,
  created_at DATETIME NOT NULL,
  FOREIGN KEY (assessment_id) REFERENCES assessments(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE amendment_changes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  amendment_id INT NOT NULL,
  field VARCHAR(40) NOT NULL,
  label VARCHAR(200) NOT NULL,
  old_value TEXT NULL,
  new_value TEXT NULL,
  FOREIGN KEY (amendment_id) REFERENCES amendments(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE reports (
  id INT AUTO_INCREMENT PRIMARY KEY,
  assessment_id INT NOT NULL,
  report_no VARCHAR(60) NOT NULL UNIQUE,
  version INT NOT NULL,
  template_version INT NOT NULL,
  generated_by INT NOT NULL,
  generated_at DATETIME NOT NULL,
  printed_at DATETIME NULL,
  FOREIGN KEY (assessment_id) REFERENCES assessments(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ---------- templates & settings ----------
CREATE TABLE report_templates (
  id INT AUTO_INCREMENT PRIMARY KEY,
  version INT NOT NULL UNIQUE,
  institute VARCHAR(160) NOT NULL,
  title VARCHAR(160) NOT NULL,
  signatories VARCHAR(255) NOT NULL,         -- comma separated
  signature_date DATE NULL,
  footer VARCHAR(60) NULL,
  show_logos TINYINT NOT NULL DEFAULT 1,
  created_by INT NULL,
  created_at DATETIME NOT NULL
) ENGINE=InnoDB;

CREATE TABLE pen_templates (
  id INT AUTO_INCREMENT PRIMARY KEY,
  band VARCHAR(12) NOT NULL,                 -- Excellent | Good | Average
  sort INT NOT NULL,
  body TEXT NOT NULL,
  UNIQUE KEY uq_band_sort (band, sort)
) ENGINE=InnoDB;

CREATE TABLE settings (
  skey VARCHAR(40) PRIMARY KEY,
  svalue VARCHAR(255) NOT NULL
) ENGINE=InnoDB;

-- ---------- audit (append-only) ----------
CREATE TABLE audit_log (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NULL,
  user_name VARCHAR(120) NULL,
  role VARCHAR(40) NULL,
  activity VARCHAR(160) NOT NULL,
  ref VARCHAR(160) NULL,
  status VARCHAR(10) NOT NULL,               -- Success | Failed | Denied
  remarks VARCHAR(1000) NULL,
  ip VARCHAR(45) NULL,
  created_at DATETIME NOT NULL,
  KEY ix_audit_time (created_at)
) ENGINE=InnoDB;

DELIMITER $$
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_log FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_log is append-only';
$$
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_log FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_log is append-only';
$$
DELIMITER ;
