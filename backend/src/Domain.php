<?php
declare(strict_types=1);
namespace App;

/** Master data, report items and the subject master. */
final class Catalog
{
    private static array $cache = [];
    public const DOSSIER = ['Excellent', 'Very Good', 'Good', 'Average', 'Below Average'];
    public const GRADINGS = ['A', 'B', 'C', 'D', 'E'];
    public const FIT_FOR = ['Challenging', 'Demanding', 'Important', 'Routine'];
    public const SERVICES = ['Army', 'Navy', 'Air Force'];
    public const DOSSIER_ITEMS = ['attitude', 'integrity', 'stress', 'critical'];

    public static function items(): array
    {
        return self::$cache['items'] ??= array_map(fn($r) => ['code' => $r['code'], 'section' => (int) $r['section'], 'item_no' => $r['item_no'], 'label' => $r['label'], 'kind' => $r['kind']],
            Db::all('SELECT * FROM report_items ORDER BY sort'));
    }
    public static function course(int $id): ?array { return Db::one('SELECT * FROM courses WHERE id = ?', [$id]); }

    /** Active subjects for a course from the master. */
    public static function subjectsForCourse(int $courseId): array
    {
        return self::$cache["c$courseId"] ??= array_map([self::class, 'shape'], Db::all(
            'SELECT s.*, ri.code AS item_code, se.name AS semester FROM subjects s
             JOIN subject_courses sc ON sc.subject_id = s.id JOIN report_items ri ON ri.id = s.report_item_id JOIN semesters se ON se.id = s.semester_id
             WHERE sc.course_id = ? AND s.active = 1 ORDER BY ri.sort, se.sort, s.id', [$courseId]));
    }
    public static function shape(array $s): array
    {
        return ['id' => (int) $s['id'], 'code' => $s['code'], 'name' => $s['name'], 'item' => $s['item_code'], 'semester' => $s['semester'],
            'max' => (float) $s['max_marks'], 'tac' => (bool) $s['is_tac'], 'log' => (bool) $s['is_log']];
    }
    /** Subjects that apply to an assessment: the frozen snapshot once final marks are submitted, otherwise the live master. */
    public static function subjectsFor(array $a): array
    {
        if (!empty($a['subject_snapshot'])) return json_decode($a['subject_snapshot'], true);
        return self::subjectsForCourse((int) $a['course_id']);
    }
    public static function clear(): void { self::$cache = []; }
}

/** Who may see what. Enforced on every query, not just in menus. */
final class Access
{
    public static function canSee(array $u, array $a): bool
    {
        return match ($u['role']) {
            'admin', 'coe', 'deo' => true,
            'dcci' => !in_array($a['status'], Status::ENTRY, true),
            'hof' => $a['service'] === $u['division'] && !in_array($a['status'], Status::ENTRY, true),
            default => false,
        };
    }
    /** SQL fragment restricting a list query (aliases: a = assessments, st = students). */
    public static function scope(array $u): array
    {
        $entry = "'" . implode("','", Status::ENTRY) . "'";
        return match ($u['role']) {
            'hof' => ["st.service = ? AND a.status NOT IN ($entry)", [$u['division']]],
            'dcci' => ["a.status NOT IN ($entry)", []],
            default => ['1 = 1', []],
        };
    }
    public static function seeMarks(array $u): bool { return in_array($u['role'], ['admin', 'coe', 'deo'], true); }
    public static function seeTotals(array $u): bool { return in_array($u['role'], ['admin', 'coe'], true); }
    public static function seeResults(array $u): bool { return in_array($u['role'], ['admin', 'coe', 'hof', 'dcci'], true); }

    public static function assessment(Request $r, int $id): array
    {
        $a = Repo::load($id);
        if (!$a) throw new HttpError(404, 'Record not found');
        if (!self::canSee($r->user, $a)) {
            Audit::log($r->user, 'Direct record access attempt', $a['ref_no'], 'Denied', 'Outside scope: ' . ($r->user['division'] ?? $r->user['role']) . ' vs ' . $a['service'] . ' / ' . $a['status'], $r->ip);
            throw new HttpError(403, "Access denied. Record {$a['ref_no']} is outside your authorised scope. This attempt has been logged.");
        }
        return $a;
    }
}

/** Loads and saves assessments as a flat data array. */
final class Repo
{
    public const SQL = 'SELECT a.*, st.ic_number AS ic, st.service, st.rank_name AS rank_name, st.first_name, st.surname, st.decoration, st.corps, c.code AS course
        FROM assessments a JOIN students st ON st.id = a.student_id JOIN courses c ON c.id = a.course_id';

    public static function load(int $id): ?array
    {
        $a = Db::one(self::SQL . ' WHERE a.id = ?', [$id]);
        if (!$a) return null;
        $a['marks'] = self::marks([$id])[$id] ?? [];
        return $a;
    }
    /** @return array<int, array<int,float>> marks by assessment id then subject id */
    public static function marks(array $ids): array
    {
        $out = [];
        if (!$ids) return $out;
        foreach (Db::all('SELECT assessment_id, subject_id, marks FROM assessment_marks WHERE assessment_id IN (' . Db::in($ids) . ')', $ids) as $m)
            $out[(int) $m['assessment_id']][(int) $m['subject_id']] = (float) $m['marks'];
        return $out;
    }
    /** Fields as the front-end form uses them. */
    public static function data(array $a): array
    {
        return ['ic' => $a['ic'], 'service' => $a['service'], 'rank' => $a['rank_name'], 'first' => $a['first_name'], 'surname' => $a['surname'],
            'decoration' => $a['decoration'], 'corps' => $a['corps'], 'course_id' => (int) $a['course_id'], 'batch' => $a['batch'], 'assessment_date' => $a['assessment_date'],
            'attitude' => $a['attitude'], 'integrity' => $a['integrity'], 'stress' => $a['stress'], 'critical' => $a['critical'],
            'dissertation' => $a['dissertation'], 'intel' => $a['intel'], 'instructor' => $a['instructor'], 'grading' => $a['grading'],
            'oom' => $a['oom'] === null ? '' : (string) $a['oom'], 'fit_for' => $a['fit_for'], 'adverse' => $a['adverse'],
            'pen_picture' => $a['pen_picture'], 'trg' => $a['trg'], 'adm' => $a['adm'], 'wks' => $a['wks'],
            'marks' => array_map(fn($v) => (string) (fmod($v, 1.0) == 0.0 ? (int) $v : $v), $a['marks'])];
    }
    /** Normalises a client payload into the data shape. */
    public static function fromInput(array $in, ?array $base = null): array
    {
        $d = $base ?? [];
        foreach (['ic', 'service', 'rank', 'first', 'surname', 'decoration', 'corps', 'batch', 'assessment_date', 'attitude', 'integrity', 'stress', 'critical',
                     'dissertation', 'intel', 'instructor', 'grading', 'oom', 'fit_for', 'adverse', 'pen_picture', 'trg', 'adm', 'wks'] as $k) {
            if (array_key_exists($k, $in)) $d[$k] = is_string($in[$k]) ? trim(mb_substr($in[$k], 0, $k === 'pen_picture' ? 2000 : 255)) : $in[$k];
        }
        if (isset($d['ic'])) $d['ic'] = strtoupper((string) $d['ic']);
        if (array_key_exists('course_id', $in)) $d['course_id'] = (int) $in['course_id'];
        if (isset($in['marks']) && is_array($in['marks'])) {
            $d['marks'] = $d['marks'] ?? [];
            foreach ($in['marks'] as $sid => $v) $d['marks'][(int) $sid] = $v === null ? '' : trim((string) $v);
        }
        return $d;
    }
    public static function nextRef(): string
    {
        $n = Settings::int('next_ref', 1001);
        Settings::set('next_ref', (string) ($n + 1));
        return 'AR-' . $n;
    }
    /** Writes the data array to students / assessments / marks. */
    public static function save(int $aid, array $d, array $user, array $subjects): void
    {
        $a = Db::one('SELECT student_id FROM assessments WHERE id = ?', [$aid]);
        Db::update('students', ['service' => $d['service'], 'rank_name' => $d['rank'], 'first_name' => $d['first'], 'surname' => $d['surname'],
            'decoration' => $d['decoration'] ?: '-', 'corps' => $d['corps'], 'updated_at' => Db::now()], 'id = ?', [$a['student_id']]);
        $nz = fn($v) => ($v === '' || $v === null) ? null : $v;
        Db::update('assessments', ['course_id' => $d['course_id'], 'batch' => $d['batch'], 'assessment_date' => $nz($d['assessment_date'] ?? null),
            'attitude' => $nz($d['attitude'] ?? null), 'integrity' => $nz($d['integrity'] ?? null), 'stress' => $nz($d['stress'] ?? null), 'critical' => $nz($d['critical'] ?? null),
            'dissertation' => $nz($d['dissertation'] ?? null), 'intel' => $nz($d['intel'] ?? null), 'instructor' => $nz($d['instructor'] ?? null), 'grading' => $nz($d['grading'] ?? null),
            'oom' => ($d['oom'] ?? '') === '' ? null : (int) $d['oom'], 'fit_for' => $nz($d['fit_for'] ?? null), 'adverse' => $nz($d['adverse'] ?? null),
            'pen_picture' => $nz($d['pen_picture'] ?? null), 'trg' => $nz($d['trg'] ?? null), 'adm' => $nz($d['adm'] ?? null), 'wks' => $nz($d['wks'] ?? null),
            'updated_at' => Db::now()], 'id = ?', [$aid]);
        $valid = array_column($subjects, 'id');
        foreach ($d['marks'] ?? [] as $sid => $v) {
            if (!in_array((int) $sid, $valid, true)) continue;
            Db::q('DELETE FROM assessment_marks WHERE assessment_id = ? AND subject_id = ?', [$aid, $sid]);
            if ($v !== '' && $v !== null) Db::insert('assessment_marks', ['assessment_id' => $aid, 'subject_id' => (int) $sid, 'marks' => (float) $v, 'entered_by' => $user['id'], 'entered_at' => Db::now()]);
        }
    }
}

/** Grades, totals and the automatic 7.1 employment recommendation. */
final class Scoring
{
    public static function grade(float $pct): string { return $pct >= 75 ? 'Excellent' : ($pct >= 70 ? 'Very Good' : ($pct >= 65 ? 'Good' : 'Satisfactory')); }

    public static function items(array $subjects, array $marks, array $d): array
    {
        $out = [];
        foreach (Catalog::items() as $it) {
            if ($it['kind'] === 'dossier') { $out[$it['code']] = ['grade' => $d[$it['code']] ?: '—', 'kind' => 'dossier']; continue; }
            $got = 0.0; $max = 0.0; $ok = true; $n = 0;
            foreach ($subjects as $s) {
                if ($s['item'] !== $it['code']) continue;
                $n++; $max += $s['max'];
                if (isset($marks[$s['id']])) $got += $marks[$s['id']]; else $ok = false;
            }
            $ok = $ok && $n > 0; $pct = $max ? $got / $max * 100 : 0;
            $out[$it['code']] = ['got' => $got, 'max' => $max, 'pct' => round($pct, 2), 'complete' => $ok, 'grade' => $ok ? self::grade($pct) : ($n ? '—' : 'N/A'), 'kind' => 'marks'];
        }
        return $out;
    }
    public static function totals(array $subjects, array $marks): array
    {
        $got = 0.0; $max = 0.0; $done = 0;
        foreach ($subjects as $s) { $max += $s['max']; if (isset($marks[$s['id']])) { $got += $marks[$s['id']]; $done++; } }
        $n = count($subjects);
        return ['got' => $got, 'max' => $max, 'pct' => $max ? round($got / $max * 100, 2) : 0, 'done' => $done, 'n' => $n, 'complete' => $n > 0 && $done === $n];
    }
    public static function overall(array $subjects, array $marks): string
    {
        $t = self::totals($subjects, $marks);
        return $t['complete'] ? self::grade($t['pct']) : 'Pending';
    }

    /** Tac Phase % (sum) or Logistics average % for one record; null if incomplete. */
    public static function tagValue(array $subjects, array $marks, string $tag, string $mode): ?float
    {
        $S = array_filter($subjects, fn($s) => $s[$tag]);
        if (!$S) return null;
        $g = 0; $m = 0; $ps = [];
        foreach ($S as $s) { if (!isset($marks[$s['id']])) return null; $g += $marks[$s['id']]; $m += $s['max']; $ps[] = $marks[$s['id']] / $s['max'] * 100; }
        return $mode === 'avg' ? array_sum($ps) / count($ps) : $g / $m * 100;
    }

    /** 7.1 rows. Operations/Logistics are ranked within the officer's own service in the same course and batch. */
    public static function employment(array $a, array $subjects, array $marks): array
    {
        $rows = Db::all(Repo::SQL . ' WHERE a.course_id = ? AND a.batch = ? AND st.service = ? AND a.status <> ?', [$a['course_id'], $a['batch'], $a['service'], Status::REJ]);
        $allMarks = Repo::marks(array_map(fn($x) => (int) $x['id'], $rows));
        $calc = function (string $tag, string $mode, float $thr, float $top, string $lab) use ($rows, $allMarks, $a, $subjects, $marks) {
            $me = self::tagValue($subjects, $marks, $tag, $mode);
            if ($me === null) return ['v' => '—', 'basis' => array_filter($subjects, fn($s) => $s[$tag]) ? "Pending: $lab marks not complete" : "No subject tagged for $lab"];
            $vals = [];
            foreach ($rows as $x) {
                if ((int) $x['id'] === (int) $a['id']) continue;
                $v = self::tagValue(Catalog::subjectsFor($x), $allMarks[(int) $x['id']] ?? [], $tag, $mode);
                if ($v !== null) $vals[] = $v;
            }
            $vals[] = $me;
            $n = count($vals); $rank = 1 + count(array_filter($vals, fn($v) => $v > $me + 1e-9)); $cut = max(1, (int) ceil($n * $top / 100));
            $ok = $me > $thr && $rank <= $cut;
            return ['v' => $ok ? 'Y' : 'N', 'basis' => sprintf('%s %.1f%% (needs >%s%%) · rank %d of %d %s (top %s%% = %d)', $lab, $me, $thr, $rank, $n, $a['service'], $top, $cut)];
        };
        return [
            'ops' => $calc('tac', 'sum', (float) Settings::get('ops_pct', 65), (float) Settings::get('ops_top', 30), 'Tac Phase'),
            'log' => $calc('log', 'avg', (float) Settings::get('log_pct', 60), (float) Settings::get('log_top', 60), 'Logistics average'),
            'intel' => ['v' => $a['intel'] ?: '—', 'basis' => 'Service HQ recommendation'],
            'trg' => ['v' => $a['trg'] ?: '—', 'basis' => 'HoF recommendation'],
            'adm' => ['v' => $a['adm'] ?: '—', 'basis' => 'HoF recommendation'],
            'wks' => ['v' => $a['wks'] ?: '—', 'basis' => 'HoF recommendation'],
        ];
    }
}

/** Field rules shared by data entry, final submission, HOF inputs and corrections. */
final class Validator
{
    public const LABELS = ['ic' => 'IC Number', 'service' => 'Service / Division', 'rank' => 'Rank', 'first' => 'First Name', 'surname' => 'Surname', 'decoration' => 'Decoration',
        'corps' => 'Regiment / Corps / Branch', 'course_id' => 'Course', 'batch' => 'Serial / Batch', 'assessment_date' => 'Assessment Date',
        'attitude' => 'Attitude (dossier)', 'integrity' => 'Integrity (dossier)', 'stress' => 'Ability to Withstand Stress (dossier)', 'critical' => 'Critical and Innovative Thinking (dossier)',
        'dissertation' => '6. Research Topic (Dissertation)', 'intel' => '7.1.3 Intelligence – service HQ recommendation', 'instructor' => "7.2 Recommended to be an 'Instructor'",
        'grading' => '8. Grading', 'oom' => '9. Order of Merit', 'fit_for' => '10. Fit for Grade 1 Staff Appointments', 'adverse' => '11. Adverse / advisory remarks communicated',
        'pen_picture' => '5. Pen Picture', 'trg' => '7.1.4 Training – HoF recommendation', 'adm' => '7.1.5 Administrative – HoF recommendation', 'wks' => '7.1.6 Works – HoF recommendation'];
    public const HOF_FIELDS = ['pen_picture', 'trg', 'adm', 'wks'];
    public const OPTIONAL = ['decoration'];

    public static function label(string $f, array $subjects): string
    {
        if (str_starts_with($f, 'm_')) { foreach ($subjects as $s) if ('m_' . $s['id'] === $f) return "{$s['name']} ({$s['max']})"; }
        return self::LABELS[$f] ?? $f;
    }

    /** stage: save (format only) | deo (everything except HOF inputs) | full (everything) */
    public static function run(array $d, ?int $selfId, string $stage, array $subjects): array
    {
        $E = [];
        if (empty($d['course_id'])) $d['course_id'] = null;
        $add = function (string $f, string $m, string $t) use (&$E) { $E[] = ['field' => $f, 'message' => $m, 'type' => $t]; };
        $blank = fn($v) => $v === null || trim((string) $v) === '';
        foreach (self::LABELS as $f => $l) {
            if (in_array($f, self::HOF_FIELDS, true) && $stage !== 'full') continue;
            if ($blank($d[$f] ?? null)) { if ($stage !== 'save' && !in_array($f, self::OPTIONAL, true)) $add($f, "$l is mandatory", 'missing'); }
        }
        foreach ($subjects as $s) {
            $v = $d['marks'][$s['id']] ?? '';
            $f = 'm_' . $s['id'];
            if ($blank($v)) { if ($stage !== 'save') $add($f, "{$s['name']} is mandatory", 'missing'); continue; }
            if (!preg_match('/^\d+(\.\d+)?$/', (string) $v)) $add($f, 'Enter a valid non-negative number', 'invalid');
            elseif (round((float) $v * 2) != (float) $v * 2) $add($f, 'Marks must be in steps of 0.5', 'invalid');
            elseif ((float) $v > $s['max']) $add($f, "Exceeds maximum of {$s['max']} marks", 'invalid');
        }
        $in = fn($f, array $opts, string $msg) => (!$blank($d[$f] ?? null) && !in_array($d[$f], $opts, true)) ? $add($f, $msg, 'invalid') : null;
        if (!$blank($d['ic'] ?? null) && !preg_match('/' . Settings::get('ic_pattern', '^IC[0-9]{5}[A-Z]$') . '/', $d['ic'])) $add('ic', 'Invalid format – ' . Settings::get('ic_hint'), 'invalid');
        $in('service', Catalog::SERVICES, 'Invalid division/service');
        foreach (Catalog::DOSSIER_ITEMS as $f) $in($f, Catalog::DOSSIER, 'Choose a dossier grade from the list');
        $in('grading', Catalog::GRADINGS, 'Invalid grading');
        $in('fit_for', Catalog::FIT_FOR, 'Invalid value');
        $in('instructor', ['R', 'NR'], 'R or NR');
        $in('adverse', ['Yes', 'Not applicable'], 'Invalid value');
        foreach (['intel', 'trg', 'adm', 'wks'] as $f) $in($f, ['Y', 'N'], 'Y or N');
        if (!empty($d['course_id']) && !Db::val('SELECT COUNT(*) FROM courses WHERE id = ? AND active = 1', [$d['course_id']])) $add('course_id', 'Course not in master list', 'invalid');
        if (!$blank($d['batch'] ?? null) && !Db::val('SELECT COUNT(*) FROM batches WHERE code = ?', [$d['batch']])) $add('batch', 'Batch not in master list', 'invalid');
        if (!$blank($d['assessment_date'] ?? null)) {
            $dt = \DateTime::createFromFormat('Y-m-d', (string) $d['assessment_date']);
            if (!$dt || $dt->format('Y-m-d') !== $d['assessment_date']) $add('assessment_date', 'Use a valid date', 'invalid');
            elseif ($d['assessment_date'] > date('Y-m-d')) $add('assessment_date', 'Assessment date cannot be in the future', 'invalid');
        }
        if (!$blank($d['rank'] ?? null) && !$blank($d['service'] ?? null) && !Db::val('SELECT COUNT(*) FROM ranks WHERE service = ? AND name = ?', [$d['service'], $d['rank']]))
            $add('rank', "Rank “{$d['rank']}” does not belong to {$d['service']}", 'logic');
        if (!$blank($d['corps'] ?? null) && !$blank($d['service'] ?? null) && !Db::val('SELECT COUNT(*) FROM corps WHERE service = ? AND name = ?', [$d['service'], $d['corps']]))
            $add('corps', "“{$d['corps']}” is not a {$d['service']} corps/branch", 'logic');
        if (!$blank($d['ic'] ?? null)) {
            $st = Db::one('SELECT * FROM students WHERE ic_number = ?', [$d['ic']]);
            if ($st) {
                $dup = Db::one('SELECT ref_no FROM assessments WHERE student_id = ? AND course_id = ? AND batch = ? AND status <> ? AND id <> ?', [$st['id'], $d['course_id'] ?? 0, $d['batch'] ?? '', Status::REJ, $selfId ?? 0]);
                if ($dup) $add('ic', "Duplicate IC Number – {$d['ic']} already has assessment {$dup['ref_no']} in this course and batch", 'duplicate');
                $same = fn($a, $b) => mb_strtolower(trim((string) $a)) === mb_strtolower(trim((string) $b));
                $own = $selfId ? Db::val('SELECT COUNT(*) FROM assessments WHERE id = ? AND student_id = ?', [$selfId, $st['id']]) : 0;
                $others = Db::val('SELECT COUNT(*) FROM assessments WHERE student_id = ? AND id <> ?', [$st['id'], $selfId ?? 0]);
                if ((!$own || $others) && (!$same($st['first_name'], $d['first'] ?? '') || !$same($st['surname'], $d['surname'] ?? '')))
                    $add('surname', "IC Number {$d['ic']} is already registered to {$st['rank_name']} {$st['first_name']} {$st['surname']}", 'duplicate');
            }
        }
        if (!$blank($d['oom'] ?? null)) {
            if (!preg_match('/^[1-9]\d*$/', (string) $d['oom'])) $add('oom', 'Order of Merit must be a whole number of 1 or more', 'invalid');
            else {
                $c = Db::one(Repo::SQL . ' WHERE a.course_id = ? AND a.batch = ? AND a.oom = ? AND a.status <> ? AND a.id <> ?', [$d['course_id'] ?? 0, $d['batch'] ?? '', (int) $d['oom'], Status::REJ, $selfId ?? 0]);
                if ($c) $add('oom', "Order of Merit {$d['oom']} is already given to {$c['rank_name']} {$c['first_name']} {$c['surname']}", 'logic');
            }
        }
        if ($stage === 'full' && !$blank($d['pen_picture'] ?? null) && mb_strlen(trim($d['pen_picture'])) < 40) $add('pen_picture', 'Pen picture is too short (minimum 40 characters)', 'invalid');
        foreach ($E as &$e) $e['label'] = self::label($e['field'], $subjects);
        return $E;
    }

    public static function summary(array $E, array $d, array $subjects, string $stage): array
    {
        $req = count(self::LABELS) - count(self::OPTIONAL) - ($stage === 'full' ? 0 : count(self::HOF_FIELDS)) + count($subjects);
        $cnt = fn($t) => count(array_filter($E, fn($e) => $e['type'] === $t));
        $t = Scoring::totals($subjects, array_map('floatval', array_filter($d['marks'] ?? [], fn($v) => $v !== '' && $v !== null)));
        return ['total_fields' => count(self::LABELS) + count($subjects) - ($stage === 'full' ? 0 : count(self::HOF_FIELDS)), 'mandatory' => $req, 'mandatory_done' => $req - $cnt('missing'),
            'marks_done' => $t['done'], 'marks_total' => $t['n'], 'errors' => count($E), 'duplicate' => $cnt('duplicate'), 'missing' => $cnt('missing'),
            'invalid' => $cnt('invalid') + $cnt('logic'), 'status' => $E ? 'Pending Correction' : 'Ready to submit'];
    }
}
