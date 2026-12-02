<?php
declare(strict_types=1);
namespace App\Controllers;

use App\{Access, Audit, Catalog, Db, HttpError, Repo, Request, Scoring, Settings, Status};

/** Course result sheet (Masterdata equivalent) and assessment reports. */
final class ResultsController
{
    private static function guard(Request $r): void
    {
        if (!Access::seeTotals($r->user)) throw new HttpError(403, 'Results are visible to the COE and Super Admin only');
    }

    private static function build(int $cid, string $batch): array
    {
        $subjects = Catalog::subjectsForCourse($cid);
        $rows = Db::all(Repo::SQL . ' WHERE a.course_id = ? AND a.batch = ? AND a.status <> ? ORDER BY st.ic_number', [$cid, $batch, Status::REJ]);
        $marks = Repo::marks(array_map(fn($x) => (int) $x['id'], $rows));
        $out = [];
        foreach ($rows as $a) {
            $a['marks'] = $marks[(int) $a['id']] ?? [];
            $subs = Catalog::subjectsFor($a);
            $d = Repo::data($a);
            $t = Scoring::totals($subs, $a['marks']);
            $out[] = ['id' => (int) $a['id'], 'ref_no' => $a['ref_no'], 'ic' => $a['ic'], 'rank' => $a['rank_name'], 'first' => $a['first_name'], 'surname' => $a['surname'],
                'decoration' => $a['decoration'], 'corps' => $a['corps'], 'service' => $a['service'], 'status' => $a['status'], 'status_label' => Status::LABELS[$a['status']],
                'marks' => $a['marks'], 'items' => Scoring::items($subs, $a['marks'], $d), 'totals' => $t,
                'employment' => array_map(fn($e) => $e['v'], Scoring::employment($a, $subs, $a['marks'])), 'data' => $d];
        }
        $done = array_values(array_filter($out, fn($x) => $x['totals']['complete']));
        usort($done, fn($p, $q) => $q['totals']['got'] <=> $p['totals']['got']);
        $rank = [];
        foreach ($done as $i => $x) $rank[$x['id']] = $i + 1;
        foreach ($out as &$x) $x['computed_rank'] = $rank[$x['id']] ?? null;
        return ['subjects' => $subjects, 'items' => Catalog::items(), 'rows' => $out];
    }

    /** GET /api/results?course_id&batch */
    public static function sheet(Request $r): array
    {
        self::guard($r);
        return self::build((int) ($r->query['course_id'] ?? 0), (string) ($r->query['batch'] ?? 'I'));
    }

    /** GET /api/results/csv?course_id&batch */
    public static function csv(Request $r): void
    {
        self::guard($r);
        $cid = (int) ($r->query['course_id'] ?? 0); $batch = (string) ($r->query['batch'] ?? 'I');
        $res = self::build($cid, $batch);
        $code = Db::val('SELECT code FROM courses WHERE id = ?', [$cid]) ?? 'course';
        $H = ['IC Number', 'Rank', 'First Name', 'Surname', 'Decoration', 'Regt/Corps', 'Service'];
        foreach ($res['items'] as $it) {
            if ($it['kind'] === 'dossier') { $H[] = $it['label']; continue; }
            foreach ($res['subjects'] as $s) if ($s['item'] === $it['code']) $H[] = "{$s['name']} ({$s['max']})";
            $H[] = "{$it['label']} %"; $H[] = "{$it['label']} Grade";
        }
        array_push($H, 'Total', 'Percentage', 'Computed rank', 'Order of Merit', 'Pen Picture', 'Dissertation', '7.1.1 Operations', '7.1.2 Logistics', '7.1.3 Intelligence',
            '7.1.4 Training', '7.1.5 Administrative', '7.1.6 Works', 'Instructor', 'Grading', 'Fit for', 'Adverse remarks communicated', 'Status');
        $f = fopen('php://temp', 'w+');
        fwrite($f, "\xEF\xBB\xBF");
        fputcsv($f, $H);
        foreach ($res['rows'] as $x) {
            $line = [$x['ic'], $x['rank'], $x['first'], $x['surname'], $x['decoration'], $x['corps'], $x['service']];
            foreach ($res['items'] as $it) {
                if ($it['kind'] === 'dossier') { $line[] = $x['items'][$it['code']]['grade']; continue; }
                foreach ($res['subjects'] as $s) if ($s['item'] === $it['code']) $line[] = $x['marks'][$s['id']] ?? '';
                $ii = $x['items'][$it['code']];
                $line[] = $ii['complete'] ? $ii['pct'] : ''; $line[] = $ii['grade'];
            }
            $e = $x['employment']; $d = $x['data'];
            array_push($line, $x['totals']['got'], $x['totals']['complete'] ? $x['totals']['pct'] : '', $x['computed_rank'], $d['oom'], $d['pen_picture'], $d['dissertation'],
                $e['ops'], $e['log'], $e['intel'], $e['trg'], $e['adm'], $e['wks'], $d['instructor'], $d['grading'], $d['fit_for'], $d['adverse'], $x['status_label']);
            fputcsv($f, array_map(fn($v) => is_string($v) && preg_match('/^[=+\-@]/', $v) ? "'" . $v : $v, $line));
        }
        rewind($f);
        Audit::log($r->user, 'Result sheet downloaded', "$code $batch", 'Success', '', $r->ip);
        header('Content-Type: text/csv; charset=utf-8');
        header('Content-Disposition: attachment; filename="Results_' . preg_replace('/\W/', '', $code) . '_' . preg_replace('/\W/', '', $batch) . '.csv"');
        echo stream_get_contents($f);
    }
}

final class ReportController
{
    private static function guard(Request $r): void
    {
        if ($r->user['role'] !== 'coe') throw new HttpError(403, 'Reports are generated and printed by the COE only');
    }

    /** GET /api/reports – final-approved records and their latest report */
    public static function index(Request $r): array
    {
        self::guard($r);
        $in = [...Status::FINALS, Status::AMD];
        $rows = Db::all(Repo::SQL . ' WHERE a.status IN (' . Db::in($in) . ') ORDER BY a.updated_at DESC', $in);
        return ['rows' => array_map(function ($a) {
            $rep = Db::one('SELECT report_no, generated_at, printed_at FROM reports WHERE assessment_id = ? ORDER BY id DESC', [$a['id']]);
            return ['id' => (int) $a['id'], 'ref_no' => $a['ref_no'], 'ic' => $a['ic'], 'name' => trim("{$a['rank_name']} {$a['first_name']} {$a['surname']}"), 'course' => $a['course'], 'batch' => $a['batch'],
                'status' => $a['status'], 'status_label' => Status::LABELS[$a['status']], 'locked' => $a['status'] === Status::AMD, 'latest' => $rep];
        }, $rows)];
    }

    /** GET /api/assessments/{id}/report – everything needed to render the certificate */
    public static function data(Request $r): array
    {
        self::guard($r);
        $a = Access::assessment($r, $r->id());
        if (!in_array($a['status'], Status::FINALS, true)) throw new HttpError(409, 'Only final-approved records without a pending correction can be reported');
        $subjects = Catalog::subjectsFor($a);
        $d = Repo::data($a);
        $tpl = Db::one('SELECT * FROM report_templates ORDER BY version DESC');
        $current = Db::one('SELECT * FROM reports WHERE assessment_id = ? AND version = ? ORDER BY id DESC', [$a['id'], $a['version']]);
        return ['assessment' => ['id' => (int) $a['id'], 'ref_no' => $a['ref_no'], 'version' => (int) $a['version'], 'course' => $a['course'], 'batch' => $a['batch'], 'status' => $a['status']],
            'data' => $d, 'items' => Catalog::items(), 'grades' => array_map(fn($x) => $x['grade'], Scoring::items($subjects, $a['marks'], $d)),
            'employment' => array_map(fn($e) => $e['v'], Scoring::employment($a, $subjects, $a['marks'])),
            'template' => ['version' => (int) $tpl['version'], 'institute' => $tpl['institute'], 'title' => $tpl['title'], 'signatories' => array_map('trim', explode(',', $tpl['signatories'])),
                'signature_date' => $tpl['signature_date'], 'footer' => $tpl['footer'], 'show_logos' => (bool) $tpl['show_logos']],
            'report' => $current];
    }

    /** POST /api/assessments/{id}/report – issue (or re-issue) a report number */
    public static function generate(Request $r): array
    {
        self::guard($r);
        $a = Access::assessment($r, $r->id());
        if (!in_array($a['status'], Status::FINALS, true)) throw new HttpError(409, 'Only final-approved records can be reported');
        $tplv = (int) Db::val('SELECT MAX(version) FROM report_templates');
        $n = (int) Db::val('SELECT COUNT(*) FROM reports WHERE assessment_id = ? AND version = ?', [$a['id'], $a['version']]);
        $no = sprintf('MIT/IAR/%s-%s/%s/R%d%s', $a['course'], $a['batch'], substr($a['ref_no'], 3), $a['version'], $n ? '-' . ($n + 1) : '');
        Db::tx(function () use ($a, $no, $tplv, $r, $n) {
            Db::insert('reports', ['assessment_id' => $a['id'], 'report_no' => $no, 'version' => $a['version'], 'template_version' => $tplv, 'generated_by' => $r->user['id'], 'generated_at' => Db::now()]);
            Status::set((int) $a['id'], Status::REP, $r->user, ($n ? 'Regenerated ' : 'Issued ') . $no);
        });
        Audit::log($r->user, 'Report generated', "{$a['ic']} · {$a['ref_no']}", 'Success', $no, $r->ip);
        return self::data($r);
    }

    /** POST /api/reports/{id}/printed */
    public static function printed(Request $r): array
    {
        self::guard($r);
        $rep = Db::one('SELECT * FROM reports WHERE id = ?', [$r->id()]);
        if (!$rep) throw new HttpError(404, 'Report not found');
        $a = Repo::load((int) $rep['assessment_id']);
        Db::tx(function () use ($rep, $a, $r) {
            Db::update('reports', ['printed_at' => Db::now()], 'id = ?', [$rep['id']]);
            if (in_array($a['status'], Status::FINALS, true) && $a['status'] !== Status::PUB) Status::set((int) $a['id'], Status::PUB, $r->user, 'Printed ' . $rep['report_no']);
        });
        Audit::log($r->user, 'Report printed', "{$a['ic']} · {$a['ref_no']}", 'Success', $rep['report_no'], $r->ip);
        return ['ok' => true];
    }
}
