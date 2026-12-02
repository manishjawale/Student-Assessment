# Individual Assessment Report System – MIT

Web application for the Military Institute of Technology. It manages the whole assessment process:

- a subject master;
- semester-wise marks entry;
- HOF pen pictures;
- partial approval by the COE (with two-factor) and final approval by the DC&CI;
- corrections;
- the course result sheet;
- printing the Individual Assessment Report.

| Layer | Technology | Folder |
|---|---|---|
| Front end | React 18 + Vite | `frontend/` |
| Back end | PHP 8.1+ REST API (no framework, PDO) | `backend/` |
| Database | MySQL 8 / MariaDB 10.6+ | `database/` |

---

## 1. Folder structure

```
iar-system/
├── database/
│   ├── schema.sql          tables, keys, append-only audit triggers
│   ├── seed.sql            masters, 20 subjects, templates, 8 demo users, 12 sample records
│   └── backup.sh           nightly mysqldump script
├── backend/
│   ├── public/             web root: index.php (router) + .htaccess
│   ├── config/             config.php (+ config.local.php for your server)
│   ├── src/
│   │   ├── Core.php        Db, Request, Settings, Audit, Roles, Status
│   │   ├── Auth.php        login, lockout, sessions, password policy, OTP
│   │   ├── Domain.php      subject master, access rules, scoring, 7.1 employment, validation
│   │   └── Controllers/    Assessment, Marks, Workflow, Results/Report, Admin/Subject
│   └── storage/            logs (keep outside the web root, or deny access – .htaccess included)
├── frontend/
│   ├── src/                App.jsx, api.js, ui.jsx, pages/*.jsx, styles.css
│   ├── public/             logos
│   └── vite.config.js      dev proxy for /api
└── tests/api_test.mjs      end-to-end API test (56 checks)
```

## 2. Installation (Windows with XAMPP, or Linux)

**Requirements**
- PHP 8.1 or later with `pdo_mysql` and `mbstring`.
- MySQL 8 or MariaDB 10.6 or later.
- Apache with `mod_rewrite`.
- Node.js 18 or later, needed only to build the front end.

### 2.1 Database
```bash
mysql -u root -p < database/schema.sql
mysql -u root -p iar_system < database/seed.sql
# recommended: a dedicated DB user
mysql -u root -p -e "CREATE USER 'iar_app'@'localhost' IDENTIFIED BY 'StrongPass#2026'; GRANT SELECT,INSERT,UPDATE,DELETE ON iar_system.* TO 'iar_app'@'localhost';"
```
You can import the files through phpMyAdmin instead. Import `schema.sql` first, then `seed.sql` into `iar_system`.

### 2.2 Back end (PHP API)
1. Copy `backend/config/config.local.example.php` to `config.local.php` and set the database login.
2. Point Apache at `backend/public`. Either:
   - **XAMPP:** copy the project to `C:\xampp\htdocs\iar-system`. The API is then at `http://localhost/iar-system/backend/public/api/...`.
   - **Virtual host / alias:** use `Alias /api /path/iar-system/backend/public` together with `AllowOverride All`.
3. Quick test without Apache: `cd backend/public && php -S 127.0.0.1:8080 index.php`, then open `http://127.0.0.1:8080/api/meta`. It should answer `{"error":"Not signed in"}`.

### 2.3 Front end (React)
```bash
cd frontend
npm install
npm run dev          # http://localhost:5173 – /api is proxied to http://127.0.0.1:8080
# with XAMPP instead of php -S:
IAR_API=http://localhost/iar-system/backend/public npm run dev
```
**Production build:**
1. Run `npm run build`.
2. Copy `frontend/dist/*` to the web root.
3. Serve the API on the same host under `/api` (Apache alias above). No CORS is needed when both share a host.
4. If the API lives elsewhere, set `VITE_API_BASE` in `frontend/.env` before building.

### 2.4 Demo logins
Every demo user has the password **`Mit@12345`**. Change or deactivate these accounts before go-live.

| Login | Role |
|---|---|
| sa.admin | Super Admin |
| coe.office | COE (Controller of Examinations) |
| dcci | DC&CI |
| deo.central, deo.central2 | Central Data Entry Operator |
| hof.army, hof.navy, hof.af | HOF – Army / Navy / Air Force |

## 3. Workflow and statuses

```
Subject master (Super Admin)
  → Marks Entry in Progress    semester-wise, subject-wise; partial saves
  → Final Marks Submitted – Pending HOF    subject list frozen for this record
  → HOF Inputs Added – Pending COE Approval    pen picture + 7.1.4–7.1.6 Y/N
  → COE Approved – Pending DC&CI Final Approval    OTP required, bulk allowed
  → Final Approved    DC&CI, bulk allowed
  → Report Generated → Published/Printed    COE only
Corrections: Final Approved → Correction Pending Approval → COE (OTP) → DC&CI again → revised report
Returns: COE → data entry or HOF; DC&CI → COE. Rejected: COE.
```

## 4. Who sees what (enforced in the API, not only in menus)

| | Super Admin | COE | DC&CI | Data Entry | HOF |
|---|---|---|---|---|---|
| Subject master | edit | view | – | – | – |
| Enter / edit marks (entry stage) | ✓ | ✓ | – | ✓ (central) | – |
| See subject marks | ✓ | ✓ | – | ✓ (no results) | – |
| See grades / results | ✓ | ✓ | after final marks | – | own division, after final marks, grades only |
| Pen picture + Training/Admin/Works | – | – | – | – | ✓ |
| Partial approval (2FA) | – | ✓ | – | – | – |
| Final approval | – | – | ✓ | – | – |
| Request correction | ✓ | ✓ | – | ✓ | – |
| Approve correction (2FA) | – | ✓ | – | – | – |
| Result sheet / CSV | ✓ | ✓ | – | – | – |
| Generate / print report | – | ✓ | – | – | – |
| Users, parameters, report template, audit | ✓ | – | – | – | – |
| Masters, pen templates, 7.1 criteria | ✓ | ✓ | – | – | – |

## 5. Calculation rules

- **Grade for each Part I item:** subject marks are summed against the summed maximum. ≥75% is Excellent, ≥70% Very Good, ≥65% Good, otherwise Satisfactory. This is the rule from the workbook.
- **Dossier items:** Attitude, Integrity, Stress and Critical Thinking are entered as grades.
- **7.1.1 Operations:** Y if the Tac Phase marks are above 65% **and** the officer is in the top 30% of their own service in the same course and batch.
- **7.1.2 Logistics:** Y if the average of the logistics subjects is above 60% **and** the officer is in the top 60% of their own service.
- **Which subjects count for 7.1:** tick "Tac Phase" or "Logistics" on each subject in the subject master. The percentages are editable in Masters & Settings.
- **7.1.3 Intelligence:** entered by data entry, as recommended by the service HQ.
- **7.1.4–7.1.6 Training, Administrative, Works:** given by the HOF.
- **Pen picture drafts:** the HOF gets three drafts for the suggested band (Excellent / Good / Average), filled with the officer's name, strongest and weakest qualities and employment. The templates are editable.

## 6. Security implemented

- **Passwords:** stored as bcrypt hashes. The policy (length and character classes) and password expiry are configurable. The account locks after 5 failed attempts. A new account or a reset forces a password change.
- **Sessions:** a random 256-bit bearer token, stored only as a SHA-256 hash. The session ends after 15 minutes of inactivity (configurable), enforced on the server.
- **Two-factor:** an OTP is required for COE approvals. It is hashed, expires after 5 minutes, allows 3 attempts and can be used once.
- **Access control:** division scoping and role checks run on every API call. Tampering with a URL or ID returns 403 and is written to the audit log.
- **Database queries:** all use PDO prepared statements. Inputs are validated on the server.
- **Audit log:** append-only. MySQL triggers reject any UPDATE or DELETE on it. It records logins, OTP attempts, denied access, every workflow step, marks changes, settings and user changes.
- **Other protections:**
  - formula characters in CSV cells are neutralised;
  - security headers are sent;
  - CORS is limited to the configured origin.

## 7. Before go-live checklist

1. Set `'otp_demo' => false` in `config.local.php`. Connect SMS or e-mail delivery in `src/Auth.php` → `Notifier::sendOtp()`.
2. Serve the site over HTTPS only (TLS certificate on Apache).
3. Delete or reset all demo users. Create real users; each gets a one-time temporary password.
4. Remove the sample students and assessments from `seed.sql`, or delete them after testing.
5. Load the real subject list, semesters and NTSC subjects in the subject master.
6. Schedule `database/backup.sh` (cron or Windows Task Scheduler) and test a restore.
7. Keep `backend/storage` and `config` outside the public web root, or keep their deny rules.

## 8. API summary
All endpoints are under `/api` and need `Authorization: Bearer <token>`, except login.

- `POST auth/login`, `auth/logout`, `auth/change-password` · `GET auth/me`, `meta`, `dashboard`
- `GET/POST assessments` · `GET/PUT assessments/{id}` · `POST assessments/validate`, `assessments/submit-final-bulk`
- `POST assessments/{id}/submit-final | hof-inputs | reject | amendments` · `GET assessments/{id}/pen-drafts`
- `GET/PUT marks/sheet` · `GET marks/readiness`
- `POST otp`, `approvals/coe`, `approvals/dcci`, `approvals/return` · `GET amendments` · `POST amendments/{id}/approve | reject`
- `GET results`, `results/csv`, `reports` · `GET/POST assessments/{id}/report` · `POST reports/{id}/printed`
- `GET/POST subjects` · `PUT/DELETE subjects/{id}` · `POST subjects/{id}/toggle`
- `GET/POST users` · `POST users/{id}/toggle | reset-password` · `GET/PUT settings` · `PUT masters`
- `GET/PUT pen-templates` · `GET/POST report-template` · `GET audit`, `backup`

## 9. Testing
```bash
# with the API running on http://127.0.0.1:8080 and a freshly seeded database
node tests/api_test.mjs          # 56 checks: roles, scoping, OTP, workflow, corrections, results, users
```
`npm run dev` plus a browser covers the UI. The development build was tested end to end in Chrome on:
- **back end:** PHP 8.3 with the SQLite driver, because no MySQL server was available;
- **front end:** React 19.

**Run the same tests on your MySQL server once:**
- **SQL compatibility:** the SQL used is plain MySQL.
- **Audit-log triggers:** check that they reject updates and deletes.
- **Version change:** check the front end under React 18, the version in package.json.

## 10. Points to confirm with the customer
- NTSC subject list and maximum marks. It currently uses the DSTSC subjects.
- Which subjects form "Tac Phase marks" and the Logistics average. Currently Joint Exercise + Op Logistics & Tactics, and Op Logistics + Financial & Asset Mgt + Project & Quality Mgt.
- Which semester each subject belongs to. The current split is a sample.
- "Top 30% / 60%": built as within the officer's own service in the course and batch.
- OTP channel (SMS, e-mail or authenticator app), and whether the DC&CI also needs OTP.
