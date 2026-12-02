<?php
declare(strict_types=1);
namespace App\Controllers;

use App\{Access, Audit, Catalog, Db, HttpError, Repo, Request, Scoring, Settings, Status, Validator};

final class AssessmentController
{
    private const ENTRY_ROLES = ['deo', 'coe', 'admin'];

    /** GET /api/assessments – scoped list with one result column per role. */
    public static function index(Request $r): array
    {
        $u = $r->user;
        [$scope, $p] = Access::scope($u);
        $w = [$scope];
        $q = $r->query;
        if (!empty($q['group']) && isset(Status::GROUPS[$q['group']])) { $g = Status::GROUPS[$q['group']]; $w[] = 'a.status IN (' . Db::in($g) . ')'; $p = [...$p, ...$g]; }
        if (!empty($q['status'])) { $w[] = 'a.status = ?'; $p[] = $q['status']; }
        if (!empty($q['course_id'])) { $w[] = 'a.course_id = ?'; $p[] = (int) $q['course_id']; }
        if (!empty($q['batch'])) { $w[] = 'a.batch = ?'; $p[] = $q['batch']; }
        if (!empty($q['service']) && $u['role'] !== 'hof') { $w[] = 'st.service = ?'; $p[] = $q['service']; }
        if (!empty($q['from'])) { $w[] = 'a.assessment_date >= ?'; $p[] = $q['from']; }
        if (!empty($q['to'])) { $w[] = 'a.assessment_date <= ?'; $p[] = $q['to']; }
        if (!empty($q['q'])) {
            $like = '%' . mb_substr(trim($q['q']), 0, 60) . '%';
            $w[] = '(st.ic_number LIKE ? OR st.first_name LIKE ? OR st.surname LIKE ? OR st.corps LIKE ? OR a.ref_no LIKE ? OR st.rank_name LIKE ?)';
            array_push($p, $like, $like, $like, $like, $like, $like);
        }
        $rows = Db::all(Repo::SQL . ' WHERE ' . implode(' AND ', $w) . ' ORDER BY a.updated_at DESC, a.id DESC LIMIT ' . min(500, max(1, (int) ($q['limit'] ?? 500))), $p);
        $marks = Repo::marks(array_map(fn($x) => (int) $x['id'], $rows));
        return ['rows' => array_map(fn($a) => self::row($u, $a, $marks[(int) $a['id']] ?? []), $rows)];
    }

    public static function row(array $u, array $a, array $marks): array
    {
        $subjects = Catalog::subjectsFor($a);
        $t = Scoring::totals($subjects, $marks);
        $res = match (true) {
            Access::seeTotals($u) => $t['complete'] ? sprintf('%s/%s', +$t['got'], +$t['max']) : "{$t['done']}/{$t['n']} subj.",
            $u['role'] === 'deo' => "{$t['done']}/{$t['n']} subjects",
            default => Scoring::overall($subjects, $marks),
        };
        return ['id' => (int) $a['id'], 'ref_no' => $a['ref_no'], 'ic' => $a['ic'], 'rank' => $a['rank_name'], 'first' => $a['first_name'], 'surname' => $a['surname'],
            'service' => $a['service'], 'course' => $a['course'], 'course_id' => (int) $a['course_id'], 'batch' => $a['batch'], 'status' => $a['status'],
            'status_label' => Status::LABELS[$a['status']] ?? $a['status'], 'result' => $res, 'updated_at' => $a['updated_at'],
            'marks' => Access::seeMarks($u) ? $marks : null, 'pct' => Access::seeTotals($u) && $t['complete'] ? $t['pct'] : null];
    }

    /** GET /api/assessments/{id} – detail shaped by role. */
    public static function show(Request $r): array
    {
        $a = Access::assessment($r, $r->id());
        return self::view($r->user, $a);
    }

    public static function view(array $u, array $a): array
    {
        $subjects = Catalog::subjectsFor($a);
        $marks = $a['marks'];
        $d = Repo::data($a);
        $isEntry = in_array($a['status'], Status::ENTRY, true);
        $pending = Db::one("SELECT * FROM amendments WHERE assessment_id = ? AND state = 'Pending'", [$a['id']]);
        $out = ['id' => (int) $a['id'], 'ref_no' => $a['ref_no'], 'status' => $a['status'], 'status_label' => Status::LABELS[$a['status']], 'version' => (int) $a['version'],
            'course' => $a['course'], 'course_id' => (int) $a['course_id'], 'batch' => $a['batch'], 'frozen' => !empty($a['subject_snapshot'])];
        $t = Scoring::totals($subjects, $marks);
        $out['marks_done'] = $t['done']; $out['marks_total'] = $t['n'];
        if (!Access::seeMarks($u)) { unset($d['marks']); if (!Access::seeTotals($u)) $d['oom'] = null; }
        $out['data'] = $d;
        $out['subjects'] = Access::seeMarks($u) ? $subjects : [];
        if (Access::seeResults($u)) {
            $items = Scoring::items($subjects, $marks, $d + ['attitude' => $a['attitude'], 'integrity' => $a['integrity'], 'stress' => $a['stress'], 'critical' => $a['critical']]);
            if (!Access::seeTotals($u)) foreach ($items as &$it) { unset($it['got'], $it['max'], $it['pct']); }
            unset($it);
            $out['items'] = $items;
            $out['overall'] = Scoring::overall($subjects, $marks);
            $emp = Scoring::employment($a, $subjects, $marks);
            if (!Access::seeTotals($u)) foreach ($emp as &$e) { if (str_contains($e['basis'], '%')) $e['basis'] = $e['v'] === 'Y' ? 'Meets the criteria' : 'Does not meet the criteria'; }
            unset($e);
            $out['employment'] = $emp;
        }
        if (Access::seeTotals($u)) $out['totals'] = $t;
        $out['history'] = array_map(fn($h) => ['status' => $h['status'], 'status_label' => Status::LABELS[$h['status']] ?? $h['status'], 'by' => $h['name'], 'role' => \App\Roles::label($h),
            'remarks' => $h['remarks'], 'at' => $h['created_at']],
            Db::all('SELECT h.*, u.name, u.role, u.division FROM status_history h JOIN users u ON u.id = h.user_id WHERE h.assessment_id = ? ORDER BY h.id DESC', [$a['id']]));
        $hideMarks = !Access::seeMarks($u);
        $chg = fn($amId) => array_values(array_filter(Db::all('SELECT field, label, old_value, new_value FROM amendment_changes WHERE amendment_id = ?', [$amId]), fn($c) => !$hideMarks || !str_starts_with($c['field'], 'm_')));
        if ($pending) $out['pending'] = ['id' => (int) $pending['id'], 'reason' => $pending['reason'], 'at' => $pending['created_at'], 'by' => Db::val('SELECT name FROM users WHERE id = ?', [$pending['requested_by']]), 'changes' => $chg($pending['id'])];
        if (Access::seeMarks($u))
            $out['amendments'] = array_map(fn($m) => ['id' => (int) $m['id'], 'state' => $m['state'], 'reason' => $m['reason'], 'by' => $m['req_name'], 'at' => $m['created_at'], 'decided_by' => $m['dec_name'], 'decided_at' => $m['decided_at'], 'remarks' => $m['decision_remarks'], 'changes' => $chg($m['id'])],
                Db::all("SELECT m.*, u1.name AS req_name, u2.name AS dec_name FROM amendments m JOIN users u1 ON u1.id = m.requested_by LEFT JOIN users u2 ON u2.id = m.decided_by WHERE m.assessment_id = ? AND m.state <> 'Pending' ORDER BY m.id DESC", [$a['id']]));
        if (in_array($u['role'], ['coe', 'admin'], true))
            $out['reports'] = Db::all('SELECT r.id, r.report_no, r.version, r.template_version, r.generated_at, r.printed_at, u.name AS generated_by FROM reports r JOIN users u ON u.id = r.generated_by WHERE r.assessment_id = ? ORDER BY r.id DESC', [$a['id']]);
        $ready = $isEntry && !Validator::run(Repo::data($a), (int) $a['id'], 'deo', $subjects);
        $act = [];
        $role = $u['role'];
        if ($isEntry && in_array($role, self::ENTRY_ROLES, true)) { $act[] = 'edit'; if ($ready) $act[] = 'submit_final'; }
        if ($role === 'hof' && $a['status'] === Status::HOF && $a['service'] === $u['division']) $act[] = 'hof_inputs';
        if ($role === 'coe' && $a['status'] === Status::COE) array_push($act, 'coe_approve', 'return', 'reject');
        if ($role === 'dcci' && $a['status'] === Status::DCCI) array_push($act, 'dcci_approve', 'return');
        if ($role === 'coe' && $a['status'] === Status::AMD) $act[] = 'amend_decide';
        if (in_array($a['status'], Status::FINALS, true) && !$pending && in_array($role, self::ENTRY_ROLES, true)) $act[] = 'amend_request';
        if ($role === 'coe' && in_array($a['status'], Status::FINALS, true) && !$pending) $act[] = 'report';
        $out['actions'] = $act;
        return $out;
    }

    private static function requireEntryRole(Request $r): void
    {
        if (!in_array($r->user['role'], self::ENTRY_ROLES, true)) throw new HttpError(403, 'Not authorised for data entry');
    }

    /** POST /api/assessments – enrol a student (marks may be added later). */
    public static function store(Request $r): array
    {
        self::requireEntryRole($r);
        $d = Repo::fromInput($r->body);
        if (empty($d['ic'])) throw new HttpError(422, 'IC Number is required', ['errors' => [['field' => 'ic', 'message' => 'IC Number is required', 'type' => 'missing']]]);
        foreach (['service', 'rank', 'first', 'surname', 'corps', 'batch'] as $f) if (empty($d[$f])) throw new HttpError(422, Validator::LABELS[$f] . ' is required to enrol a student', ['errors' => [['field' => $f, 'message' => 'Required to enrol', 'type' => 'missing']]]);
        if (empty($d['course_id'])) throw new HttpError(422, 'Course is required');
        $subjects = Catalog::subjectsForCourse((int) $d['course_id']);
        $E = Validator::run($d, null, 'save', $subjects);
        if ($E) throw new HttpError(422, count($E) . ' value(s) need correction', ['errors' => $E]);
        $id = Db::tx(function () use ($d, $r, $subjects) {
            $st = Db::one('SELECT id FROM students WHERE ic_number = ?', [$d['ic']]);
            $sid = $st ? (int) $st['id'] : Db::insert('students', ['ic_number' => $d['ic'], 'service' => $d['service'], 'rank_name' => $d['rank'], 'first_name' => $d['first'],
                'surname' => $d['surname'], 'decoration' => $d['decoration'] ?: '-', 'corps' => $d['corps'], 'created_at' => Db::now()]);
            $aid = Db::insert('assessments', ['ref_no' => Repo::nextRef(), 'student_id' => $sid, 'course_id' => $d['course_id'], 'batch' => $d['batch'], 'status' => Status::DRAFT,
                'created_by' => $r->user['id'], 'created_at' => Db::now(), 'updated_at' => Db::now()]);
            Repo::save($aid, $d, $r->user, $subjects);
            Status::history($aid, Status::DRAFT, $r->user, 'Student enrolled');
            return $aid;
        });
        $a = Repo::load($id);
        Audit::log($r->user, 'Student enrolled', "{$a['ic']} · {$a['ref_no']}", 'Success', count($a['marks']) . ' subject marks entered', $r->ip);
        return self::view($r->user, $a);
    }

    /** PUT /api/assessments/{id} – save progress (any subset of fields and marks). */
    public static function update(Request $r): array
    {
        self::requireEntryRole($r);
        $a = Access::assessment($r, $r->id());
        if (!in_array($a['status'], Status::ENTRY, true)) throw new HttpError(409, 'Record is locked for entry. Request a correction instead.');
        $d = Repo::fromInput($r->body, Repo::data($a));
        if ($d['ic'] !== $a['ic']) throw new HttpError(422, 'IC Number cannot be changed after enrolment');
        $subjects = empty($a['subject_snapshot']) ? Catalog::subjectsForCourse((int) $d['course_id']) : Catalog::subjectsFor($a);
        $E = Validator::run($d, (int) $a['id'], 'save', $subjects);
        if ($E) throw new HttpError(422, count($E) . ' value(s) need correction', ['errors' => $E]);
        Db::tx(fn() => Repo::save((int) $a['id'], $d, $r->user, $subjects));
        $a = Repo::load((int) $a['id']);
        Audit::log($r->user, 'Entry saved', "{$a['ic']} · {$a['ref_no']}", 'Success', count($a['marks']) . '/' . count($subjects) . ' subject marks', $r->ip);
        return self::view($r->user, $a);
    }

    /** POST /api/assessments/validate – check a draft payload (new or existing) and return the transaction summary. */
    public static function check(Request $r): array
    {
        self::requireEntryRole($r);
        $id = (int) ($r->body['id'] ?? 0);
        $base = null; $subjects = null;
        if ($id) { $a = Access::assessment($r, $id); $base = Repo::data($a); if (!empty($a['subject_snapshot'])) $subjects = Catalog::subjectsFor($a); }
        $d = Repo::fromInput($r->body['data'] ?? [], $base);
        $subjects ??= Catalog::subjectsForCourse((int) ($d['course_id'] ?? 0));
        $stage = in_array($r->body['stage'] ?? 'deo', ['save', 'deo', 'full'], true) ? $r->body['stage'] : 'deo';
        $E = Validator::run($d, $id ?: null, $stage, $subjects);
        return ['errors' => $E, 'summary' => Validator::summary($E, $d, $subjects, $stage)];
    }

    /** Final submission: freezes the subject list and routes the record to the HOF of its division. */
    public static function finalise(Request $r, array $a): ?array
    {
        if (!in_array($a['status'], Status::ENTRY, true)) return [['field' => 'status', 'message' => 'Not in data entry', 'type' => 'invalid']];
        $subjects = Catalog::subjectsFor($a);
        $E = Validator::run(Repo::data($a), (int) $a['id'], 'deo', $subjects);
        if ($E) {
            if ($a['status'] === Status::DRAFT) Status::set((int) $a['id'], Status::VF, $r->user, count($E) . ' item(s) pending');
            Audit::log($r->user, 'Final submission failed validation', "{$a['ic']} · {$a['ref_no']}", 'Failed', count($E) . ' error(s)', $r->ip);
            return $E;
        }
        $was = $a['status'] === Status::RET;
        Db::tx(function () use ($a, $r, $subjects, $was) {
            if (empty($a['subject_snapshot'])) Db::update('assessments', ['subject_snapshot' => json_encode($subjects, JSON_UNESCAPED_UNICODE)], 'id = ?', [$a['id']]);
            Db::update('assessments', ['submitted_at' => Db::now()], 'id = ?', [$a['id']]);
            Status::history((int) $a['id'], Status::VS, $r->user);
            Status::set((int) $a['id'], Status::HOF, $r->user, ($was ? 'Resubmitted after correction. ' : '') . 'Final marks submitted · routed to HOF – ' . $a['service']);
        });
        Audit::log($r->user, $was ? 'Record resubmitted' : 'Final marks submitted', "{$a['ic']} · {$a['ref_no']}", 'Success', 'Routed to HOF – ' . $a['service'], $r->ip);
        return null;
    }

    /** POST /api/assessments/{id}/submit-final */
    public static function submitFinal(Request $r): array
    {
        self::requireEntryRole($r);
        $a = Access::assessment($r, $r->id());
        if ($E = self::finalise($r, $a)) throw new HttpError(422, count($E) . ' item(s) pending – record not submitted', ['errors' => $E]);
        return self::view($r->user, Repo::load((int) $a['id']));
    }

    /** POST /api/assessments/submit-final-bulk {ids} */
    public static function submitFinalBulk(Request $r): array
    {
        self::requireEntryRole($r);
        $ok = []; $skipped = [];
        foreach ($r->ids() as $id) {
            $a = Repo::load($id);
            if (!$a) continue;
            if ($E = self::finalise($r, $a)) $skipped[] = ['ref_no' => $a['ref_no'], 'ic' => $a['ic'], 'errors' => count($E)]; else $ok[] = $a['ref_no'];
        }
        return ['submitted' => $ok, 'skipped' => $skipped];
    }

    /** GET /api/assessments/{id}/pen-drafts?band= */
    public static function penDrafts(Request $r): array
    {
        if (!in_array($r->user['role'], ['hof', 'coe', 'admin'], true)) throw new HttpError(403, 'Not authorised');
        $a = Access::assessment($r, $r->id());
        $subjects = Catalog::subjectsFor($a);
        $overall = Scoring::overall($subjects, $a['marks']);
        $suggested = $overall === 'Excellent' ? 'Excellent' : ($overall === 'Satisfactory' ? 'Average' : 'Good');
        $band = in_array($r->query['band'] ?? '', ['Excellent', 'Good', 'Average'], true) ? $r->query['band'] : $suggested;
        $vars = self::penVars($a, $subjects);
        $drafts = array_map(fn($t) => preg_replace_callback('/\{(\w+)\}/', fn($m) => $vars[$m[1]] ?? $m[0], $t['body']), Db::all('SELECT body FROM pen_templates WHERE band = ? ORDER BY sort', [$band]));
        return ['band' => $band, 'suggested' => $suggested, 'overall' => $overall, 'drafts' => $drafts];
    }

    private static function penVars(array $a, array $subjects): array
    {
        $dv = ['Excellent' => 90, 'Very Good' => 78, 'Good' => 68, 'Average' => 55, 'Below Average' => 40];
        $items = Scoring::items($subjects, $a['marks'], ['attitude' => $a['attitude'], 'integrity' => $a['integrity'], 'stress' => $a['stress'], 'critical' => $a['critical']]);
        $sc = [];
        foreach (Catalog::items() as $it) {
            $x = $items[$it['code']];
            if ($x['kind'] === 'dossier') $sc[] = [mb_strtolower($it['label']), $dv[$x['grade']] ?? 0];
            elseif ($x['grade'] !== 'N/A') $sc[] = [mb_strtolower($it['label']), $x['pct']];
        }
        usort($sc, fn($p, $q) => $q[1] <=> $p[1]);
        $emp = Scoring::employment($a, $subjects, $a['marks']);
        $names = ['ops' => 'operations', 'log' => 'logistics', 'intel' => 'intelligence', 'trg' => 'training', 'adm' => 'administrative', 'wks' => 'works'];
        $y = array_values(array_map(fn($k) => $names[$k], array_keys(array_filter($emp, fn($e) => $e['v'] === 'Y'))));
        $empText = !$y ? 'staff' : (count($y) > 1 ? implode(', ', array_slice($y, 0, -1)) . ' and ' . end($y) : $y[0]);
        return ['rank' => $a['rank_name'], 'name' => trim($a['first_name'] . ' ' . $a['surname']), 'surname' => $a['surname'], 'service' => $a['service'], 'course' => $a['course'],
            'employment' => $empText, 'dissertation' => $a['dissertation'] ?: 'the dissertation topic',
            's1' => $sc[0][0] ?? '', 's2' => $sc[1][0] ?? '', 'w1' => $sc[count($sc) - 1][0] ?? '', 'w2' => $sc[count($sc) - 2][0] ?? ''];
    }

    /** POST /api/assessments/{id}/hof-inputs {pen_picture, trg, adm, wks} */
    public static function hofInputs(Request $r): array
    {
        if ($r->user['role'] !== 'hof') throw new HttpError(403, 'Only the HOF of the division can add these inputs');
        $a = Access::assessment($r, $r->id());
        if ($a['status'] !== Status::HOF) throw new HttpError(409, 'Record is not waiting for HOF inputs');
        $pen = $r->str('pen_picture', 2000);
        $errors = [];
        if (mb_strlen($pen) < 40) $errors[] = ['field' => 'pen_picture', 'message' => 'Select a draft or write at least 40 characters', 'type' => 'invalid'];
        foreach (['trg', 'adm', 'wks'] as $f) if (!in_array($r->in($f), ['Y', 'N'], true)) $errors[] = ['field' => $f, 'message' => 'Select Y or N', 'type' => 'missing'];
        if ($errors) throw new HttpError(422, 'Complete all HOF inputs', ['errors' => $errors]);
        Db::tx(function () use ($a, $r, $pen) {
            Db::update('assessments', ['pen_picture' => $pen, 'trg' => $r->in('trg'), 'adm' => $r->in('adm'), 'wks' => $r->in('wks')], 'id = ?', [$a['id']]);
            Status::set((int) $a['id'], Status::COE, $r->user, 'Pen picture and HoF recommendations added');
        });
        Audit::log($r->user, 'HOF inputs submitted', "{$a['ic']} · {$a['ref_no']}", 'Success', '', $r->ip);
        return self::view($r->user, Repo::load((int) $a['id']));
    }

    /** POST /api/assessments/{id}/reject {remarks} – COE only */
    public static function reject(Request $r): array
    {
        if ($r->user['role'] !== 'coe') throw new HttpError(403, 'Only the COE can reject');
        $a = Access::assessment($r, $r->id());
        if ($a['status'] !== Status::COE) throw new HttpError(409, 'Record is not pending COE approval');
        $rm = $r->str('remarks');
        if ($rm === '') throw new HttpError(422, 'Remarks are required');
        Status::set((int) $a['id'], Status::REJ, $r->user, $rm);
        Audit::log($r->user, 'Record rejected', "{$a['ic']} · {$a['ref_no']}", 'Success', $rm, $r->ip);
        return self::view($r->user, Repo::load((int) $a['id']));
    }

    /** POST /api/assessments/{id}/amendments {data, reason} – correction to a final-approved record */
    public static function requestAmendment(Request $r): array
    {
        self::requireEntryRole($r);
        $a = Access::assessment($r, $r->id());
        if (!in_array($a['status'], Status::FINALS, true)) throw new HttpError(409, 'Corrections apply only to final-approved records');
        if (Db::val("SELECT COUNT(*) FROM amendments WHERE assessment_id = ? AND state = 'Pending'", [$a['id']])) throw new HttpError(409, 'A correction is already pending');
        $reason = $r->str('reason');
        if ($reason === '') throw new HttpError(422, 'Reason for correction is required');
        $in = (array) ($r->body['data'] ?? []);
        if ($r->user['role'] === 'deo') foreach (Validator::HOF_FIELDS as $f) unset($in[$f]);
        unset($in['ic'], $in['course_id'], $in['batch']);
        $old = Repo::data($a);
        $new = Repo::fromInput($in, $old);
        $subjects = Catalog::subjectsFor($a);
        $E = Validator::run($new, (int) $a['id'], 'full', $subjects);
        if ($E) throw new HttpError(422, count($E) . ' value(s) need correction', ['errors' => $E]);
        $changes = self::diff($old, $new, $subjects);
        if (!$changes) throw new HttpError(422, 'No fields were changed');
        $mid = Db::tx(function () use ($a, $r, $reason, $new, $changes) {
            $mid = Db::insert('amendments', ['assessment_id' => $a['id'], 'requested_by' => $r->user['id'], 'reason' => $reason, 'payload' => json_encode($new, JSON_UNESCAPED_UNICODE),
                'prev_status' => $a['status'], 'state' => 'Pending', 'created_at' => Db::now()]);
            foreach ($changes as $c) Db::insert('amendment_changes', ['amendment_id' => $mid] + $c);
            Status::set((int) $a['id'], Status::AMD, $r->user, count($changes) . ' field(s): ' . $reason);
            return $mid;
        });
        Audit::log($r->user, 'Correction requested', "{$a['ic']} · {$a['ref_no']}", 'Success', implode(', ', array_column($changes, 'label')), $r->ip);
        return self::view($r->user, Repo::load((int) $a['id'])) + ['amendment_id' => $mid];
    }

    public static function diff(array $old, array $new, array $subjects): array
    {
        $out = [];
        foreach (Validator::LABELS as $f => $l) {
            $o = trim((string) ($old[$f] ?? '')); $n = trim((string) ($new[$f] ?? ''));
            if ($o !== $n) $out[] = ['field' => $f, 'label' => $l, 'old_value' => $o, 'new_value' => $n];
        }
        foreach ($subjects as $s) {
            $o = (string) ($old['marks'][$s['id']] ?? ''); $n = (string) ($new['marks'][$s['id']] ?? '');
            if ($o !== '' && $n !== '' ? (float) $o !== (float) $n : $o !== $n) $out[] = ['field' => 'm_' . $s['id'], 'label' => "{$s['name']} ({$s['max']})", 'old_value' => $o, 'new_value' => $n];
        }
        return $out;
    }
}
