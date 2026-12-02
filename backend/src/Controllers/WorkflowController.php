<?php
declare(strict_types=1);
namespace App\Controllers;

use App\{Access, Audit, Catalog, Db, HttpError, Otp, Repo, Request, Status, Validator};

/** COE partial approval (two-factor), DC&CI final approval, returns, and correction decisions. */
final class WorkflowController
{
    /** POST /api/otp {purpose} – COE requests a one-time password before approving. */
    public static function otp(Request $r): array
    {
        if ($r->user['role'] !== 'coe') throw new HttpError(403, 'Two-factor approval is for the COE');
        return Otp::issue($r->user, $r->str('purpose', 120) ?: 'COE approval');
    }

    /** POST /api/approvals/coe {ids, otp_id, code} */
    public static function coeApprove(Request $r): array
    {
        if ($r->user['role'] !== 'coe') throw new HttpError(403, 'Only the COE can give partial approval');
        $ids = $r->ids();
        Otp::verify($r->user, $r->in('otp_id'), (string) $r->in('code', ''), $r->ip);
        $ok = []; $skipped = [];
        foreach ($ids as $id) {
            $a = Repo::load($id);
            if (!$a || $a['status'] !== Status::COE) { $skipped[] = ['ref_no' => $a['ref_no'] ?? "#$id", 'reason' => 'Not pending COE approval']; continue; }
            $E = Validator::run(Repo::data($a), $id, 'full', Catalog::subjectsFor($a));
            if ($E) { $skipped[] = ['ref_no' => $a['ref_no'], 'reason' => count($E) . ' item(s) incomplete']; continue; }
            Status::set($id, Status::DCCI, $r->user, 'Partial approval by COE · two-factor verified');
            Audit::log($r->user, 'COE partial approval', "{$a['ic']} · {$a['ref_no']}", 'Success', '2FA verified', $r->ip);
            $ok[] = $a['ref_no'];
        }
        return ['approved' => $ok, 'skipped' => $skipped];
    }

    /** POST /api/approvals/dcci {ids, remarks} */
    public static function dcciApprove(Request $r): array
    {
        if ($r->user['role'] !== 'dcci') throw new HttpError(403, 'Only the DC&CI can give final approval');
        $rm = $r->str('remarks') ?: 'Final approval accorded';
        $ok = []; $skipped = [];
        foreach ($r->ids() as $id) {
            $a = Repo::load($id);
            if (!$a || $a['status'] !== Status::DCCI) { $skipped[] = ['ref_no' => $a['ref_no'] ?? "#$id", 'reason' => 'Not pending DC&CI approval']; continue; }
            Db::tx(function () use ($id, $r, $rm) {
                Db::update('assessments', ['approved_by' => $r->user['id'], 'approved_at' => Db::now()], 'id = ?', [$id]);
                Status::set($id, Status::FINAL, $r->user, $rm);
            });
            Audit::log($r->user, 'DC&CI final approval', "{$a['ic']} · {$a['ref_no']}", 'Success', $rm, $r->ip);
            $ok[] = $a['ref_no'];
        }
        return ['approved' => $ok, 'skipped' => $skipped];
    }

    /** POST /api/approvals/return {ids, target: deo|hof, remarks}. COE returns to data entry or HOF; DC&CI returns to COE. */
    public static function returnRecords(Request $r): array
    {
        $role = $r->user['role'];
        if (!in_array($role, ['coe', 'dcci'], true)) throw new HttpError(403, 'Not authorised');
        $rm = $r->str('remarks');
        if ($rm === '') throw new HttpError(422, 'Remarks are required');
        $target = $r->in('target') === 'hof' ? 'hof' : 'deo';
        $done = [];
        foreach ($r->ids() as $id) {
            $a = Repo::load($id);
            if (!$a) continue;
            if ($role === 'dcci' && $a['status'] === Status::DCCI) { Status::set($id, Status::COE, $r->user, 'Returned by DC&CI: ' . $rm); $what = 'Returned to COE'; }
            elseif ($role === 'coe' && $a['status'] === Status::COE && $target === 'hof') { Status::set($id, Status::HOF, $r->user, 'Returned to HOF by COE: ' . $rm); $what = 'Returned to HOF'; }
            elseif ($role === 'coe' && $a['status'] === Status::COE) { Status::set($id, Status::RET, $r->user, $rm); $what = 'Returned to data entry'; }
            else continue;
            Audit::log($r->user, $what, "{$a['ic']} · {$a['ref_no']}", 'Success', $rm, $r->ip);
            $done[] = $a['ref_no'];
        }
        return ['returned' => $done];
    }

    /** GET /api/amendments */
    public static function amendments(Request $r): array
    {
        if (!in_array($r->user['role'], ['coe', 'admin', 'deo'], true)) throw new HttpError(403, 'Not authorised');
        $rows = Db::all("SELECT m.*, a.ref_no, st.ic_number AS ic, st.rank_name, st.first_name, st.surname, u1.name AS req_name, u2.name AS dec_name
            FROM amendments m JOIN assessments a ON a.id = m.assessment_id JOIN students st ON st.id = a.student_id
            JOIN users u1 ON u1.id = m.requested_by LEFT JOIN users u2 ON u2.id = m.decided_by ORDER BY m.state = 'Pending' DESC, m.id DESC LIMIT 300");
        return ['rows' => array_map(fn($m) => ['id' => (int) $m['id'], 'assessment_id' => (int) $m['assessment_id'], 'ref_no' => $m['ref_no'], 'ic' => $m['ic'],
            'name' => trim("{$m['rank_name']} {$m['first_name']} {$m['surname']}"), 'state' => $m['state'], 'reason' => $m['reason'], 'by' => $m['req_name'], 'at' => $m['created_at'],
            'decided_by' => $m['dec_name'], 'decided_at' => $m['decided_at'], 'changes' => Db::all('SELECT field, label, old_value, new_value FROM amendment_changes WHERE amendment_id = ?', [$m['id']])], $rows)];
    }

    /** POST /api/amendments/{id}/approve {otp_id, code} – COE applies the correction; record goes back to DC&CI. */
    public static function approveAmendment(Request $r): array
    {
        if ($r->user['role'] !== 'coe') throw new HttpError(403, 'Only the COE approves corrections');
        $m = Db::one("SELECT * FROM amendments WHERE id = ? AND state = 'Pending'", [$r->id()]);
        if (!$m) throw new HttpError(404, 'No pending correction');
        Otp::verify($r->user, $r->in('otp_id'), (string) $r->in('code', ''), $r->ip);
        $a = Repo::load((int) $m['assessment_id']);
        $new = json_decode($m['payload'], true);
        $new['marks'] = array_combine(array_map('intval', array_keys($new['marks'] ?? [])), array_values($new['marks'] ?? []));
        Db::tx(function () use ($a, $m, $new, $r) {
            Repo::save((int) $a['id'], $new, $r->user, Catalog::subjectsFor($a));
            Db::update('assessments', ['version' => (int) $a['version'] + 1], 'id = ?', [$a['id']]);
            Db::update('amendments', ['state' => 'Approved', 'decided_by' => $r->user['id'], 'decided_at' => Db::now()], 'id = ?', [$m['id']]);
            Status::set((int) $a['id'], Status::DCCI, $r->user, 'Correction approved by COE (2FA) – version ' . ((int) $a['version'] + 1) . '; awaiting DC&CI re-approval');
        });
        $changes = Db::all('SELECT label, old_value, new_value FROM amendment_changes WHERE amendment_id = ?', [$m['id']]);
        Audit::log($r->user, 'Correction approved', "{$a['ic']} · {$a['ref_no']}", 'Success', implode('; ', array_map(fn($c) => "{$c['label']}: {$c['old_value']} → {$c['new_value']}", $changes)), $r->ip);
        return AssessmentController::view($r->user, Repo::load((int) $a['id']));
    }

    /** POST /api/amendments/{id}/reject {remarks} */
    public static function rejectAmendment(Request $r): array
    {
        if ($r->user['role'] !== 'coe') throw new HttpError(403, 'Only the COE decides corrections');
        $m = Db::one("SELECT * FROM amendments WHERE id = ? AND state = 'Pending'", [$r->id()]);
        if (!$m) throw new HttpError(404, 'No pending correction');
        $rm = $r->str('remarks');
        if ($rm === '') throw new HttpError(422, 'Remarks are required');
        $a = Repo::load((int) $m['assessment_id']);
        Db::tx(function () use ($a, $m, $r, $rm) {
            Db::update('amendments', ['state' => 'Rejected', 'decided_by' => $r->user['id'], 'decided_at' => Db::now(), 'decision_remarks' => $rm], 'id = ?', [$m['id']]);
            Status::set((int) $a['id'], $m['prev_status'], $r->user, 'Correction rejected: ' . $rm);
        });
        Audit::log($r->user, 'Correction rejected', "{$a['ic']} · {$a['ref_no']}", 'Success', $rm, $r->ip);
        return AssessmentController::view($r->user, Repo::load((int) $a['id']));
    }
}
