<?php
declare(strict_types=1);
namespace App\Controllers;

use App\{Access, Audit, Auth, Catalog, Db, HttpError, Request, Roles, Settings, Status};

final class AdminController
{
    private static function admin(Request $r): void { if ($r->user['role'] !== 'admin') throw new HttpError(403, 'Super Admin only'); }
    private static function adminOrCoe(Request $r): void { if (!in_array($r->user['role'], ['admin', 'coe'], true)) throw new HttpError(403, 'Super Admin or COE only'); }

    /** GET /api/meta – master lists the front end needs */
    public static function meta(Request $r): array
    {
        $grp = fn($t) => array_reduce(Db::all("SELECT service, name FROM $t ORDER BY service, sort, name"), function ($c, $x) { $c[$x['service']][] = $x['name']; return $c; }, []);
        return ['courses' => Db::all('SELECT id, code, name, active FROM courses ORDER BY id'), 'batches' => array_column(Db::all('SELECT code FROM batches ORDER BY sort'), 'code'),
            'semesters' => Db::all('SELECT id, name FROM semesters ORDER BY sort'), 'services' => Catalog::SERVICES, 'ranks' => $grp('ranks'), 'corps' => $grp('corps'),
            'items' => Catalog::items(), 'dossier' => Catalog::DOSSIER, 'gradings' => Catalog::GRADINGS, 'fit_for' => Catalog::FIT_FOR, 'statuses' => Status::LABELS, 'groups' => Status::GROUPS,
            'params' => ['ic_hint' => Settings::get('ic_hint'), 'ops_pct' => Settings::int('ops_pct'), 'ops_top' => Settings::int('ops_top'), 'log_pct' => Settings::int('log_pct'),
                'log_top' => Settings::int('log_top'), 'otp_enabled' => Settings::get('otp_enabled') === '1', 'session_timeout_min' => Settings::int('session_timeout_min', 15)]];
    }

    /** GET /api/dashboard */
    public static function dashboard(Request $r): array
    {
        $u = $r->user;
        [$scope, $p] = Access::scope($u);
        $counts = [];
        foreach (Db::all("SELECT a.status, COUNT(*) AS n FROM assessments a JOIN students st ON st.id = a.student_id WHERE $scope GROUP BY a.status", $p) as $x) $counts[$x['status']] = (int) $x['n'];
        $out = ['counts' => $counts, 'total' => array_sum($counts), 'subjects' => (int) Db::val('SELECT COUNT(*) FROM subjects WHERE active = 1')];
        if (Access::seeMarks($u)) $out['progress'] = MarksController::progress();
        $q = new Request('GET', '', ['limit' => 6], [], $r->ip, '');
        $q->user = $u;
        $out['recent'] = AssessmentController::index($q)['rows'];
        return $out;
    }

    /* ---------- users ---------- */
    public static function users(Request $r): array
    {
        self::admin($r);
        return ['rows' => array_map(fn($u) => ['id' => (int) $u['id'], 'login' => $u['login'], 'name' => $u['name'], 'role' => $u['role'], 'division' => $u['division'], 'role_label' => Roles::label($u),
            'mobile' => $u['mobile'], 'email' => $u['email'], 'active' => (bool) $u['active'], 'locked' => $u['locked_until'] && strtotime($u['locked_until']) > time()], Db::all('SELECT * FROM users ORDER BY id'))];
    }
    public static function createUser(Request $r): array
    {
        self::admin($r);
        $login = $r->str('login', 60); $name = $r->str('name', 120); $role = (string) $r->in('role'); $div = $r->in('division') ?: null;
        if (!preg_match('/^[a-z0-9._-]{3,60}$/i', $login) || $name === '') throw new HttpError(422, 'Name and a login of 3–60 letters, digits, dot, dash or underscore are required');
        if (!in_array($role, Roles::ALL, true)) throw new HttpError(422, 'Invalid role');
        if ($role === 'hof' && !in_array($div, Catalog::SERVICES, true)) throw new HttpError(422, 'Assign a division to the HOF');
        if (Db::val('SELECT COUNT(*) FROM users WHERE login = ?', [$login])) throw new HttpError(422, 'Login already exists');
        $tmp = Auth::temporaryPassword();
        $id = Db::insert('users', ['login' => $login, 'name' => $name, 'role' => $role, 'division' => $role === 'hof' ? $div : null, 'password_hash' => password_hash($tmp, PASSWORD_BCRYPT),
            'must_change_password' => 1, 'mobile' => $r->str('mobile', 20) ?: null, 'email' => $r->str('email', 120) ?: null, 'active' => 1, 'created_at' => Db::now(), 'password_changed_at' => Db::now()]);
        Audit::log($r->user, 'User created', $login, 'Success', $role . ($div ? " / $div" : ''), $r->ip);
        return ['id' => $id, 'temporary_password' => $tmp];
    }
    public static function toggleUser(Request $r): array
    {
        self::admin($r);
        $u = Db::one('SELECT * FROM users WHERE id = ?', [$r->id()]);
        if (!$u || (int) $u['id'] === (int) $r->user['id']) throw new HttpError(422, 'Cannot change this user');
        Db::update('users', ['active' => $u['active'] ? 0 : 1], 'id = ?', [$u['id']]);
        if ($u['active']) Db::q('UPDATE sessions SET revoked = 1 WHERE user_id = ?', [$u['id']]);
        Audit::log($r->user, $u['active'] ? 'User deactivated' : 'User activated', $u['login'], 'Success', '', $r->ip);
        return ['ok' => true];
    }
    public static function resetPassword(Request $r): array
    {
        self::admin($r);
        $u = Db::one('SELECT * FROM users WHERE id = ?', [$r->id()]);
        if (!$u) throw new HttpError(404, 'User not found');
        $tmp = Auth::temporaryPassword();
        Db::update('users', ['password_hash' => password_hash($tmp, PASSWORD_BCRYPT), 'must_change_password' => 1, 'failed_attempts' => 0, 'locked_until' => null], 'id = ?', [$u['id']]);
        Db::q('UPDATE sessions SET revoked = 1 WHERE user_id = ?', [$u['id']]);
        Audit::log($r->user, 'Password reset issued', $u['login'], 'Success', 'Must change at next login', $r->ip);
        return ['temporary_password' => $tmp];
    }

    /* ---------- settings & masters ---------- */
    private const PARAMS = ['ic_pattern', 'ic_hint', 'session_timeout_min', 'password_min_length', 'password_expiry_days', 'lockout_attempts', 'lockout_minutes', 'otp_enabled', 'otp_expiry_min', 'ops_pct', 'ops_top', 'log_pct', 'log_top'];
    public static function settings(Request $r): array
    {
        self::adminOrCoe($r);
        return array_intersect_key(Settings::all(), array_flip(self::PARAMS));
    }
    public static function saveSettings(Request $r): array
    {
        self::adminOrCoe($r);
        $allowed = $r->user['role'] === 'admin' ? self::PARAMS : ['ops_pct', 'ops_top', 'log_pct', 'log_top'];
        foreach ($allowed as $k) {
            if (!array_key_exists($k, $r->body)) continue;
            $v = trim((string) $r->body[$k]);
            if ($k === 'ic_pattern' && @preg_match('/' . $v . '/', '') === false) throw new HttpError(422, 'Invalid IC pattern');
            if (!in_array($k, ['ic_pattern', 'ic_hint'], true) && !preg_match('/^\d{1,4}$/', $v)) throw new HttpError(422, "$k must be a number");
            Settings::set($k, mb_substr($v, 0, 255));
        }
        Audit::log($r->user, 'System parameters updated', '—', 'Success', implode(', ', array_intersect($allowed, array_keys($r->body))), $r->ip);
        return self::settings($r);
    }
    /** PUT /api/masters {courses:[{code,name,active}], batches:[], semesters:[], ranks:{svc:[]}, corps:{svc:[]}} */
    public static function saveMasters(Request $r): array
    {
        self::adminOrCoe($r);
        $clean = fn($a) => array_values(array_unique(array_filter(array_map(fn($x) => mb_substr(trim((string) $x), 0, 60), (array) $a), 'strlen')));
        Db::tx(function () use ($r, $clean) {
            foreach ((array) $r->in('courses', []) as $c) {
                $code = strtoupper(mb_substr(trim((string) ($c['code'] ?? '')), 0, 20));
                if ($code === '') continue;
                $ex = Db::one('SELECT id FROM courses WHERE code = ?', [$code]);
                if ($ex) Db::update('courses', ['name' => mb_substr((string) ($c['name'] ?? $code), 0, 120), 'active' => empty($c['active']) ? 0 : 1], 'id = ?', [$ex['id']]);
                else { $cid = Db::insert('courses', ['code' => $code, 'name' => mb_substr((string) ($c['name'] ?? $code), 0, 120), 'active' => 1]);
                    if (!empty($c['copy_subjects_from'])) Db::q('INSERT INTO subject_courses (subject_id, course_id) SELECT subject_id, ? FROM subject_courses WHERE course_id = ?', [$cid, (int) $c['copy_subjects_from']]); }
            }
            if ($r->in('batches') !== null) { $b = $clean($r->in('batches')); Db::q('DELETE FROM batches'); foreach ($b as $i => $x) Db::insert('batches', ['code' => $x, 'sort' => $i]); }
            if ($r->in('semesters') !== null) foreach ($clean($r->in('semesters')) as $i => $x) {
                if (Db::val('SELECT COUNT(*) FROM semesters WHERE name = ?', [$x])) Db::q('UPDATE semesters SET sort = ? WHERE name = ?', [$i, $x]); else Db::insert('semesters', ['name' => $x, 'sort' => $i]);
            }
            foreach (['ranks', 'corps'] as $t) if (is_array($r->in($t))) foreach ($r->in($t) as $svc => $list) {
                if (!in_array($svc, Catalog::SERVICES, true)) continue;
                Db::q("DELETE FROM $t WHERE service = ?", [$svc]);
                foreach ($clean($list) as $i => $x) Db::insert($t, ['service' => $svc, 'name' => $x, 'sort' => $i]);
            }
        });
        Catalog::clear();
        Audit::log($r->user, 'Master data updated', '—', 'Success', '', $r->ip);
        return self::meta($r);
    }

    /* ---------- templates ---------- */
    public static function penTemplates(Request $r): array
    {
        self::adminOrCoe($r);
        $out = ['Excellent' => [], 'Good' => [], 'Average' => []];
        foreach (Db::all('SELECT band, body FROM pen_templates ORDER BY band, sort') as $t) $out[$t['band']][] = $t['body'];
        return $out;
    }
    public static function savePenTemplates(Request $r): array
    {
        self::adminOrCoe($r);
        Db::tx(function () use ($r) {
            foreach (['Excellent', 'Good', 'Average'] as $b) {
                $list = array_values(array_filter(array_map(fn($x) => mb_substr(trim((string) $x), 0, 1200), (array) ($r->body[$b] ?? [])), 'strlen'));
                if (!$list) continue;
                Db::q('DELETE FROM pen_templates WHERE band = ?', [$b]);
                foreach ($list as $i => $t) Db::insert('pen_templates', ['band' => $b, 'sort' => $i + 1, 'body' => $t]);
            }
        });
        Audit::log($r->user, 'Pen picture templates updated', '—', 'Success', '', $r->ip);
        return self::penTemplates($r);
    }
    public static function reportTemplate(Request $r): array
    {
        self::adminOrCoe($r);
        return Db::one('SELECT * FROM report_templates ORDER BY version DESC');
    }
    public static function saveReportTemplate(Request $r): array
    {
        self::admin($r);
        $v = (int) Db::val('SELECT MAX(version) FROM report_templates') + 1;
        Db::insert('report_templates', ['version' => $v, 'institute' => $r->str('institute', 160) ?: 'MILITARY INSTITUTE OF TECHNOLOGY', 'title' => $r->str('title', 160) ?: 'INDIVIDUAL ASSESSMENT REPORT',
            'signatories' => $r->str('signatories', 255) ?: 'HoF,DC&CI,Commandant', 'signature_date' => $r->str('signature_date', 10) ?: null, 'footer' => $r->str('footer', 60),
            'show_logos' => $r->in('show_logos') ? 1 : 0, 'created_by' => $r->user['id'], 'created_at' => Db::now()]);
        Audit::log($r->user, 'Report template updated', "Template v$v", 'Success', '', $r->ip);
        return self::reportTemplate($r);
    }

    /* ---------- audit & backup ---------- */
    public static function audit(Request $r): array
    {
        self::admin($r);
        $q = trim((string) ($r->query['q'] ?? ''));
        if ($q === '') return ['rows' => Db::all('SELECT * FROM audit_log ORDER BY id DESC LIMIT 300')];
        $l = "%$q%";
        return ['rows' => Db::all('SELECT * FROM audit_log WHERE user_name LIKE ? OR activity LIKE ? OR ref LIKE ? OR remarks LIKE ? OR status LIKE ? ORDER BY id DESC LIMIT 300', [$l, $l, $l, $l, $l])];
    }
    /** GET /api/backup – JSON export of business data (restore is done at database level, see README) */
    public static function backup(Request $r): array
    {
        self::admin($r);
        $out = ['exported_at' => date('c')];
        foreach (['courses', 'batches', 'semesters', 'ranks', 'corps', 'report_items', 'subjects', 'subject_courses', 'students', 'assessments', 'assessment_marks', 'status_history',
                     'amendments', 'amendment_changes', 'reports', 'report_templates', 'pen_templates', 'settings'] as $t) $out[$t] = Db::all("SELECT * FROM $t");
        $out['users'] = Db::all('SELECT id, login, name, role, division, mobile, email, active, created_at FROM users');
        Audit::log($r->user, 'Backup exported', '—', 'Success', '', $r->ip);
        return $out;
    }
}

final class SubjectController
{
    /** GET /api/subjects?course_id= */
    public static function index(Request $r): array
    {
        $rows = Db::all('SELECT s.*, ri.code AS item_code, ri.section, ri.item_no, ri.label AS item_label, se.name AS semester FROM subjects s
            JOIN report_items ri ON ri.id = s.report_item_id JOIN semesters se ON se.id = s.semester_id ORDER BY ri.sort, se.sort, s.id');
        $links = [];
        foreach (Db::all('SELECT sc.subject_id, c.id, c.code FROM subject_courses sc JOIN courses c ON c.id = sc.course_id') as $l) $links[(int) $l['subject_id']][] = ['id' => (int) $l['id'], 'code' => $l['code']];
        $used = array_map('intval', array_column(Db::all('SELECT DISTINCT subject_id FROM assessment_marks'), 'subject_id'));
        $cid = (int) ($r->query['course_id'] ?? 0);
        $out = [];
        foreach ($rows as $s) {
            $courses = $links[(int) $s['id']] ?? [];
            if ($cid && (!$s['active'] || !in_array($cid, array_column($courses, 'id'), true))) continue;
            $out[] = Catalog::shape($s) + ['item_label' => $s['item_label'], 'section' => (int) $s['section'], 'item_no' => $s['item_no'], 'semester_id' => (int) $s['semester_id'],
                'active' => (bool) $s['active'], 'courses' => $courses, 'has_marks' => in_array((int) $s['id'], $used, true)];
        }
        return ['rows' => $out];
    }

    private static function input(Request $r): array
    {
        if ($r->user['role'] !== 'admin') throw new HttpError(403, 'Subjects are managed by the Super Admin');
        $name = $r->str('name', 160); $max = (float) $r->in('max', 0);
        $item = Db::one("SELECT id FROM report_items WHERE code = ? AND kind = 'marks'", [(string) $r->in('item')]);
        $sem = Db::one('SELECT id FROM semesters WHERE id = ?', [(int) $r->in('semester_id')]);
        $courses = array_map('intval', (array) $r->in('course_ids', []));
        if ($name === '' || $max <= 0 || $max > 9999 || !$item || !$sem || !$courses) throw new HttpError(422, 'Name, a positive maximum, report item, semester and at least one course are required');
        return [['name' => $name, 'max_marks' => $max, 'report_item_id' => $item['id'], 'semester_id' => $sem['id'], 'is_tac' => $r->in('tac') ? 1 : 0, 'is_log' => $r->in('log') ? 1 : 0], $courses];
    }
    private static function link(int $sid, array $courses): void
    {
        Db::q('DELETE FROM subject_courses WHERE subject_id = ?', [$sid]);
        foreach ($courses as $c) if (Db::val('SELECT COUNT(*) FROM courses WHERE id = ?', [$c])) Db::insert('subject_courses', ['subject_id' => $sid, 'course_id' => $c]);
    }
    public static function store(Request $r): array
    {
        [$row, $courses] = self::input($r);
        if (Db::val('SELECT COUNT(*) FROM subjects WHERE name = ? AND report_item_id = ?', [$row['name'], $row['report_item_id']])) throw new HttpError(422, 'A subject with this name already exists under this item');
        $id = Db::tx(function () use ($row, $courses) {
            $id = Db::insert('subjects', $row + ['code' => 'S' . strtoupper(bin2hex(random_bytes(4))), 'active' => 1, 'created_at' => Db::now()]);
            self::link($id, $courses);
            return $id;
        });
        Catalog::clear();
        Audit::log($r->user, 'Subject added', $row['name'], 'Success', "{$row['max_marks']} marks", $r->ip);
        return ['id' => $id];
    }
    public static function update(Request $r): array
    {
        [$row, $courses] = self::input($r);
        $s = Db::one('SELECT * FROM subjects WHERE id = ?', [$r->id()]);
        if (!$s) throw new HttpError(404, 'Subject not found');
        Db::tx(function () use ($row, $courses, $s) { Db::update('subjects', $row + ['updated_at' => Db::now()], 'id = ?', [$s['id']]); self::link((int) $s['id'], $courses); });
        Catalog::clear();
        Audit::log($r->user, 'Subject updated', $row['name'], 'Success', "max {$s['max_marks']} → {$row['max_marks']}", $r->ip);
        return ['ok' => true];
    }
    public static function toggle(Request $r): array
    {
        if ($r->user['role'] !== 'admin') throw new HttpError(403, 'Super Admin only');
        $s = Db::one('SELECT * FROM subjects WHERE id = ?', [$r->id()]);
        if (!$s) throw new HttpError(404, 'Subject not found');
        Db::update('subjects', ['active' => $s['active'] ? 0 : 1, 'updated_at' => Db::now()], 'id = ?', [$s['id']]);
        Audit::log($r->user, $s['active'] ? 'Subject deactivated' : 'Subject activated', $s['name'], 'Success', '', $r->ip);
        return ['ok' => true];
    }
    public static function destroy(Request $r): array
    {
        if ($r->user['role'] !== 'admin') throw new HttpError(403, 'Super Admin only');
        $s = Db::one('SELECT * FROM subjects WHERE id = ?', [$r->id()]);
        if (!$s) throw new HttpError(404, 'Subject not found');
        if (Db::val('SELECT COUNT(*) FROM assessment_marks WHERE subject_id = ?', [$s['id']])) throw new HttpError(409, 'Marks exist for this subject – deactivate it instead');
        Db::q('DELETE FROM subjects WHERE id = ?', [$s['id']]);
        Audit::log($r->user, 'Subject deleted', $s['name'], 'Success', '', $r->ip);
        return ['ok' => true];
    }
}
