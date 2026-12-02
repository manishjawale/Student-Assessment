<?php
declare(strict_types=1);
namespace App\Controllers;

use App\{Access, Audit, Catalog, Db, HttpError, Repo, Request, Scoring, Status, Validator};

/** Subject-wise (semester-wise) marks entry for a whole course and batch. */
final class MarksController
{
    private static function guard(Request $r): void
    {
        if (!Access::seeMarks($r->user)) throw new HttpError(403, 'Marks entry is for the central data entry cell, COE and Super Admin');
    }

    /** GET /api/marks/sheet?course_id&batch&subject_id */
    public static function sheet(Request $r): array
    {
        self::guard($r);
        $cid = (int) ($r->query['course_id'] ?? 0); $batch = (string) ($r->query['batch'] ?? ''); $sid = (int) ($r->query['subject_id'] ?? 0);
        $subject = null;
        foreach (Catalog::subjectsForCourse($cid) as $s) if ($s['id'] === $sid) $subject = $s;
        if (!$subject) throw new HttpError(404, 'Subject not active for this course');
        $rows = Db::all(Repo::SQL . ' WHERE a.course_id = ? AND a.batch = ? AND a.status <> ? ORDER BY st.ic_number', [$cid, $batch, Status::REJ]);
        $marks = Repo::marks(array_map(fn($x) => (int) $x['id'], $rows));
        return ['subject' => $subject, 'rows' => array_map(function ($a) use ($marks, $sid) {
            $applicable = empty($a['subject_snapshot']) || in_array($sid, array_column(json_decode($a['subject_snapshot'], true), 'id'), true);
            $v = $marks[(int) $a['id']][$sid] ?? null;
            return ['id' => (int) $a['id'], 'ref_no' => $a['ref_no'], 'ic' => $a['ic'], 'name' => trim("{$a['rank_name']} {$a['first_name']} {$a['surname']}"), 'service' => $a['service'],
                'status' => $a['status'], 'status_label' => Status::LABELS[$a['status']], 'marks' => $v === null ? '' : (string) +$v,
                'editable' => $applicable && in_array($a['status'], Status::ENTRY, true), 'applicable' => $applicable];
        }, $rows)];
    }

    /** PUT /api/marks/sheet {course_id, batch, subject_id, entries:[{id, marks}]} – all-or-nothing */
    public static function save(Request $r): array
    {
        self::guard($r);
        $cid = (int) $r->in('course_id'); $sid = (int) $r->in('subject_id');
        $subject = null;
        foreach (Catalog::subjectsForCourse($cid) as $s) if ($s['id'] === $sid) $subject = $s;
        if (!$subject) throw new HttpError(404, 'Subject not active for this course');
        $entries = $r->in('entries', []);
        if (!is_array($entries)) throw new HttpError(422, 'entries must be a list');
        $errors = []; $todo = [];
        foreach ($entries as $e) {
            $id = (int) ($e['id'] ?? 0); $v = trim((string) ($e['marks'] ?? ''));
            $a = Db::one('SELECT id, status, course_id, subject_snapshot FROM assessments WHERE id = ?', [$id]);
            if (!$a || (int) $a['course_id'] !== $cid) { $errors[] = ['id' => $id, 'message' => 'Not in this course']; continue; }
            if (!in_array($a['status'], Status::ENTRY, true)) { $errors[] = ['id' => $id, 'message' => 'Locked – use Corrections']; continue; }
            if (!empty($a['subject_snapshot']) && !in_array($sid, array_column(json_decode($a['subject_snapshot'], true), 'id'), true)) { $errors[] = ['id' => $id, 'message' => 'Subject not applicable to this record']; continue; }
            if ($v !== '') {
                if (!preg_match('/^\d+(\.\d+)?$/', $v)) { $errors[] = ['id' => $id, 'message' => 'Not a number']; continue; }
                if ((float) $v > $subject['max']) { $errors[] = ['id' => $id, 'message' => 'Max ' . $subject['max']]; continue; }
                if (round((float) $v * 2) != (float) $v * 2) { $errors[] = ['id' => $id, 'message' => 'Steps of 0.5']; continue; }
            }
            $todo[] = [$id, $v];
        }
        if ($errors) throw new HttpError(422, count($errors) . ' value(s) need correction – nothing saved', ['row_errors' => $errors]);
        $changed = 0;
        Db::tx(function () use ($todo, $sid, $r, &$changed) {
            foreach ($todo as [$id, $v]) {
                $old = Db::val('SELECT marks FROM assessment_marks WHERE assessment_id = ? AND subject_id = ?', [$id, $sid]);
                if (($old === null && $v === '') || ($old !== null && $v !== '' && (float) $old === (float) $v)) continue;
                Db::q('DELETE FROM assessment_marks WHERE assessment_id = ? AND subject_id = ?', [$id, $sid]);
                if ($v !== '') Db::insert('assessment_marks', ['assessment_id' => $id, 'subject_id' => $sid, 'marks' => (float) $v, 'entered_by' => $r->user['id'], 'entered_at' => Db::now()]);
                Db::update('assessments', ['updated_at' => Db::now()], 'id = ?', [$id]);
                $changed++;
            }
        });
        if ($changed) Audit::log($r->user, 'Marks entered', Db::val('SELECT code FROM courses WHERE id = ?', [$cid]) . ' ' . $r->str('batch', 20) . ' · ' . $subject['name'], 'Success', "$changed student(s)", $r->ip);
        return ['changed' => $changed];
    }

    /** GET /api/marks/readiness?course_id&batch – entry-stage records with per-semester progress */
    public static function readiness(Request $r): array
    {
        self::guard($r);
        $cid = (int) ($r->query['course_id'] ?? 0); $batch = (string) ($r->query['batch'] ?? '');
        $rows = Db::all(Repo::SQL . ' WHERE a.course_id = ? AND a.batch = ? AND a.status IN (' . Db::in(Status::ENTRY) . ') ORDER BY st.ic_number', [$cid, $batch, ...Status::ENTRY]);
        $marks = Repo::marks(array_map(fn($x) => (int) $x['id'], $rows));
        $sems = array_column(Db::all('SELECT name FROM semesters ORDER BY sort'), 'name');
        return ['semesters' => $sems, 'rows' => array_map(function ($a) use ($marks, $sems) {
            $a['marks'] = $marks[(int) $a['id']] ?? [];
            $subjects = Catalog::subjectsFor($a);
            $E = Validator::run(Repo::data($a), (int) $a['id'], 'deo', $subjects);
            $sem = [];
            foreach ($sems as $se) { $x = array_filter($subjects, fn($s) => $s['semester'] === $se); $sem[$se] = ['done' => count(array_filter($x, fn($s) => isset($a['marks'][$s['id']]))), 'total' => count($x)]; }
            return ['id' => (int) $a['id'], 'ref_no' => $a['ref_no'], 'ic' => $a['ic'], 'name' => trim("{$a['rank_name']} {$a['first_name']} {$a['surname']}"), 'status' => $a['status'],
                'semesters' => $sem, 'other_pending' => count(array_filter($E, fn($e) => !str_starts_with($e['field'], 'm_'))), 'errors' => count($E), 'ready' => !$E];
        }, $rows)];
    }

    /** Semester-wise progress for the dashboard. */
    public static function progress(): array
    {
        $sems = array_column(Db::all('SELECT name FROM semesters ORDER BY sort'), 'name');
        $out = [];
        foreach (Db::all('SELECT id, code FROM courses WHERE active = 1 ORDER BY id') as $c) {
            $rows = Db::all('SELECT id, course_id, subject_snapshot FROM assessments WHERE course_id = ? AND status IN (' . Db::in(Status::ENTRY) . ')', [$c['id'], ...Status::ENTRY]);
            $marks = Repo::marks(array_map(fn($x) => (int) $x['id'], $rows));
            $line = ['course' => $c['code'], 'students' => count($rows), 'semesters' => []];
            foreach ($sems as $se) {
                $done = 0; $tot = 0;
                foreach ($rows as $a) { foreach (Catalog::subjectsFor($a) as $s) if ($s['semester'] === $se) { $tot++; if (isset($marks[(int) $a['id']][$s['id']])) $done++; } }
                $line['semesters'][] = ['name' => $se, 'done' => $done, 'total' => $tot];
            }
            $out[] = $line;
        }
        return $out;
    }
}
