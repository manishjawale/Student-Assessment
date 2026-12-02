<?php
declare(strict_types=1);

use App\{Auth, Config, Http, HttpError, Request};
use App\Controllers\{AdminController as Adm, AssessmentController as Asm, MarksController as Mk, ReportController as Rep, ResultsController as Res, SubjectController as Sub, WorkflowController as Wf};

require __DIR__ . '/../src/Core.php';
require __DIR__ . '/../src/Auth.php';
require __DIR__ . '/../src/Domain.php';
foreach (glob(__DIR__ . '/../src/Controllers/*.php') as $f) require $f;

date_default_timezone_set(Config::get('timezone', 'Asia/Kolkata'));
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('Referrer-Policy: no-referrer');
header('Cache-Control: no-store');
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
if ($origin !== '' && $origin === Config::get('cors_origin')) {
    header("Access-Control-Allow-Origin: $origin");
    header('Access-Control-Allow-Headers: Authorization, Content-Type');
    header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
}
if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') { http_response_code(204); exit; }

// [method, path, handler, public?]
$routes = [
    ['POST', '/api/auth/login', [Auth::class, 'login'], true],
    ['POST', '/api/auth/logout', [Auth::class, 'logout']],
    ['GET', '/api/auth/me', fn(Request $r) => ['user' => Auth::publicUser($r->user)]],
    ['POST', '/api/auth/change-password', [Auth::class, 'changePassword']],
    ['GET', '/api/meta', [Adm::class, 'meta']],
    ['GET', '/api/dashboard', [Adm::class, 'dashboard']],

    ['GET', '/api/assessments', [Asm::class, 'index']],
    ['POST', '/api/assessments', [Asm::class, 'store']],
    ['POST', '/api/assessments/validate', [Asm::class, 'check']],
    ['POST', '/api/assessments/submit-final-bulk', [Asm::class, 'submitFinalBulk']],
    ['GET', '/api/assessments/{id}', [Asm::class, 'show']],
    ['PUT', '/api/assessments/{id}', [Asm::class, 'update']],
    ['POST', '/api/assessments/{id}/submit-final', [Asm::class, 'submitFinal']],
    ['GET', '/api/assessments/{id}/pen-drafts', [Asm::class, 'penDrafts']],
    ['POST', '/api/assessments/{id}/hof-inputs', [Asm::class, 'hofInputs']],
    ['POST', '/api/assessments/{id}/reject', [Asm::class, 'reject']],
    ['POST', '/api/assessments/{id}/amendments', [Asm::class, 'requestAmendment']],
    ['GET', '/api/assessments/{id}/report', [Rep::class, 'data']],
    ['POST', '/api/assessments/{id}/report', [Rep::class, 'generate']],

    ['GET', '/api/marks/sheet', [Mk::class, 'sheet']],
    ['PUT', '/api/marks/sheet', [Mk::class, 'save']],
    ['GET', '/api/marks/readiness', [Mk::class, 'readiness']],

    ['POST', '/api/otp', [Wf::class, 'otp']],
    ['POST', '/api/approvals/coe', [Wf::class, 'coeApprove']],
    ['POST', '/api/approvals/dcci', [Wf::class, 'dcciApprove']],
    ['POST', '/api/approvals/return', [Wf::class, 'returnRecords']],
    ['GET', '/api/amendments', [Wf::class, 'amendments']],
    ['POST', '/api/amendments/{id}/approve', [Wf::class, 'approveAmendment']],
    ['POST', '/api/amendments/{id}/reject', [Wf::class, 'rejectAmendment']],

    ['GET', '/api/results', [Res::class, 'sheet']],
    ['GET', '/api/results/csv', [Res::class, 'csv']],
    ['GET', '/api/reports', [Rep::class, 'index']],
    ['POST', '/api/reports/{id}/printed', [Rep::class, 'printed']],

    ['GET', '/api/subjects', [Sub::class, 'index']],
    ['POST', '/api/subjects', [Sub::class, 'store']],
    ['PUT', '/api/subjects/{id}', [Sub::class, 'update']],
    ['POST', '/api/subjects/{id}/toggle', [Sub::class, 'toggle']],
    ['DELETE', '/api/subjects/{id}', [Sub::class, 'destroy']],

    ['GET', '/api/users', [Adm::class, 'users']],
    ['POST', '/api/users', [Adm::class, 'createUser']],
    ['POST', '/api/users/{id}/toggle', [Adm::class, 'toggleUser']],
    ['POST', '/api/users/{id}/reset-password', [Adm::class, 'resetPassword']],
    ['GET', '/api/settings', [Adm::class, 'settings']],
    ['PUT', '/api/settings', [Adm::class, 'saveSettings']],
    ['PUT', '/api/masters', [Adm::class, 'saveMasters']],
    ['GET', '/api/pen-templates', [Adm::class, 'penTemplates']],
    ['PUT', '/api/pen-templates', [Adm::class, 'savePenTemplates']],
    ['GET', '/api/report-template', [Adm::class, 'reportTemplate']],
    ['POST', '/api/report-template', [Adm::class, 'saveReportTemplate']],
    ['GET', '/api/audit', [Adm::class, 'audit']],
    ['GET', '/api/backup', [Adm::class, 'backup']],
];

try {
    $req = Request::capture();
    $match = null;
    foreach ($routes as $rt) {
        if ($rt[0] !== $req->method) continue;
        $re = '#^' . preg_replace('#\{(\w+)\}#', '(?P<$1>\d+)', $rt[1]) . '$#';
        if (preg_match($re, $req->path, $m)) { $match = $rt; $req->params = array_filter($m, 'is_string', ARRAY_FILTER_USE_KEY); break; }
    }
    if (!$match) throw new HttpError(404, 'Not found');
    if (empty($match[3])) {
        $req->user = Auth::authenticate($req);
        $first = ['/api/auth/me', '/api/auth/change-password', '/api/auth/logout', '/api/meta'];
        if (Auth::publicUser($req->user)['must_change_password'] && !in_array($match[1], $first, true))
            throw new HttpError(403, 'Change your password before continuing', ['code' => 'password_change_required']);
    }
    $out = ($match[2])($req);
    if ($out !== null) Http::json($out);
} catch (HttpError $e) {
    Http::json(['error' => $e->getMessage()] + $e->extra, $e->status);
} catch (\Throwable $e) {
    error_log('[IAR] ' . $e);
    $dir = Config::get('log_dir');
    if (is_dir($dir) && is_writable($dir)) @file_put_contents($dir . '/error.log', date('c') . ' ' . $e . "\n", FILE_APPEND);
    Http::json(['error' => 'Server error – see storage/error.log'], 500);
}
