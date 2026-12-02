<?php
declare(strict_types=1);
namespace App;

use PDO;

final class Config
{
    private static ?array $c = null;
    public static function get(string $key, $default = null)
    {
        self::$c ??= require __DIR__ . '/../config/config.php';
        return self::$c[$key] ?? $default;
    }
}

final class Db
{
    private static ?PDO $pdo = null;

    public static function pdo(): PDO
    {
        if (!self::$pdo) {
            $c = Config::get('db');
            self::$pdo = new PDO($c['dsn'], $c['user'], $c['pass'], [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                PDO::ATTR_EMULATE_PREPARES => false,
            ]);
            if (str_starts_with($c['dsn'], 'sqlite')) { self::$pdo->exec('PRAGMA foreign_keys = ON'); }
        }
        return self::$pdo;
    }
    public static function q(string $sql, array $p = []): \PDOStatement { $s = self::pdo()->prepare($sql); $s->execute(array_values($p)); return $s; }
    public static function all(string $sql, array $p = []): array { return self::q($sql, $p)->fetchAll(); }
    public static function one(string $sql, array $p = []): ?array { $r = self::q($sql, $p)->fetch(); return $r === false ? null : $r; }
    public static function val(string $sql, array $p = []) { $r = self::q($sql, $p)->fetchColumn(); return $r === false ? null : $r; }
    public static function insert(string $table, array $row): int
    {
        $cols = array_keys($row);
        self::q("INSERT INTO $table (" . implode(',', $cols) . ') VALUES (' . implode(',', array_fill(0, count($cols), '?')) . ')', array_values($row));
        return (int) self::pdo()->lastInsertId();
    }
    public static function update(string $table, array $row, string $where, array $wp): void
    {
        if (!$row) return;
        $set = implode(',', array_map(fn($c) => "$c = ?", array_keys($row)));
        self::q("UPDATE $table SET $set WHERE $where", [...array_values($row), ...$wp]);
    }
    public static function tx(callable $fn)
    {
        $p = self::pdo();
        if ($p->inTransaction()) return $fn();
        $p->beginTransaction();
        try { $r = $fn(); $p->commit(); return $r; } catch (\Throwable $e) { $p->rollBack(); throw $e; }
    }
    public static function in(array $vals): string { return implode(',', array_fill(0, max(1, count($vals)), '?')); }
    public static function now(): string { return date('Y-m-d H:i:s'); }
}

final class HttpError extends \Exception
{
    public function __construct(public int $status, string $message, public array $extra = []) { parent::__construct($message); }
}

final class Request
{
    public array $params = [];
    public ?array $user = null;
    public function __construct(public string $method, public string $path, public array $query, public array $body, public string $ip, public string $token) {}

    public static function capture(): self
    {
        $path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
        $pos = strpos($path, '/api/');
        $path = $pos === false ? $path : substr($path, $pos);
        $raw = file_get_contents('php://input') ?: '';
        $body = $raw !== '' ? json_decode($raw, true) : [];
        if (!is_array($body)) throw new HttpError(400, 'Request body must be JSON');
        $auth = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
        $token = preg_match('/^Bearer\s+([a-f0-9]{64})$/i', $auth, $m) ? strtolower($m[1]) : '';
        return new self($_SERVER['REQUEST_METHOD'] ?? 'GET', rtrim($path, '/') ?: '/', $_GET, $body, $_SERVER['REMOTE_ADDR'] ?? '', $token);
    }
    public function in(string $k, $d = null) { return $this->body[$k] ?? $d; }
    public function str(string $k, int $max = 500): string { $v = trim((string) ($this->body[$k] ?? '')); return mb_substr($v, 0, $max); }
    public function id(string $k = 'id'): int { return (int) ($this->params[$k] ?? 0); }
    public function ids(): array { $v = $this->body['ids'] ?? []; if (!is_array($v) || !$v) throw new HttpError(422, 'Select at least one record'); return array_values(array_unique(array_map('intval', $v))); }
}

final class Http
{
    public static function json($data, int $status = 200): void
    {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }
}

final class Settings
{
    private static ?array $cache = null;
    public static function all(): array
    {
        if (self::$cache === null) { self::$cache = []; foreach (Db::all('SELECT skey, svalue FROM settings') as $r) self::$cache[$r['skey']] = $r['svalue']; }
        return self::$cache;
    }
    public static function get(string $k, $d = null) { return self::all()[$k] ?? $d; }
    public static function int(string $k, int $d = 0): int { return (int) (self::all()[$k] ?? $d); }
    public static function set(string $k, string $v): void
    {
        if (Db::val('SELECT COUNT(*) FROM settings WHERE skey = ?', [$k])) Db::q('UPDATE settings SET svalue = ? WHERE skey = ?', [$v, $k]);
        else Db::insert('settings', ['skey' => $k, 'svalue' => $v]);
        self::$cache = null;
    }
}

final class Audit
{
    public static function log(?array $user, string $activity, string $ref = '—', string $status = 'Success', string $remarks = '', string $ip = ''): void
    {
        Db::insert('audit_log', [
            'user_id' => $user['id'] ?? null, 'user_name' => $user['name'] ?? 'anonymous', 'role' => $user ? Roles::label($user) : '—',
            'activity' => mb_substr($activity, 0, 160), 'ref' => mb_substr($ref, 0, 160), 'status' => $status,
            'remarks' => mb_substr($remarks, 0, 1000), 'ip' => $ip ?: ($_SERVER['REMOTE_ADDR'] ?? ''), 'created_at' => Db::now(),
        ]);
    }
}

final class Roles
{
    public const ALL = ['admin', 'coe', 'dcci', 'deo', 'hof'];
    public static function label(array $u): string
    {
        return match ($u['role']) {
            'admin' => 'Super Admin', 'coe' => 'COE (Controller of Examinations)', 'dcci' => 'DC&CI (Final Approval)',
            'deo' => 'Central Data Entry Operator', 'hof' => 'HOF – ' . ($u['division'] ?? ''), default => $u['role'],
        };
    }
}

final class Status
{
    public const DRAFT = 'DRAFT', VF = 'VALIDATION_FAILED', VS = 'VALIDATION_SUCCESSFUL', HOF = 'SUBMITTED_HOF', COE = 'PENDING_COE',
        DCCI = 'PENDING_DCCI', FINAL = 'FINAL', RET = 'RETURNED', REJ = 'REJECTED', AMD = 'AMEND_PENDING', REP = 'REPORT_GENERATED', PUB = 'PUBLISHED';
    public const ENTRY = [self::DRAFT, self::VF, self::RET];
    public const FINALS = [self::FINAL, self::REP, self::PUB];
    public const LABELS = [
        self::DRAFT => 'Marks Entry in Progress', self::VF => 'Validation Failed', self::VS => 'Validation Successful',
        self::HOF => 'Final Marks Submitted – Pending HOF', self::COE => 'HOF Inputs Added – Pending COE Approval',
        self::DCCI => 'COE Approved – Pending DC&CI Final Approval', self::FINAL => 'Final Approved', self::RET => 'Returned for Correction',
        self::REJ => 'Rejected', self::AMD => 'Correction Pending Approval', self::REP => 'Report Generated', self::PUB => 'Published/Printed',
    ];
    public const GROUPS = [
        'draft' => [self::DRAFT, self::VF], 'hof' => [self::HOF], 'coe' => [self::COE], 'dcci' => [self::DCCI],
        'inappr' => [self::COE, self::DCCI, self::AMD], 'final' => self::FINALS, 'ret' => [self::RET], 'rej' => [self::REJ], 'amd' => [self::AMD],
    ];
    public static function history(int $aid, string $status, array $user, string $remarks = ''): void
    {
        Db::insert('status_history', ['assessment_id' => $aid, 'status' => $status, 'user_id' => $user['id'], 'remarks' => mb_substr($remarks, 0, 500), 'created_at' => Db::now()]);
    }
    public static function set(int $aid, string $status, array $user, string $remarks = ''): void
    {
        Db::update('assessments', ['status' => $status, 'updated_at' => Db::now()], 'id = ?', [$aid]);
        self::history($aid, $status, $user, $remarks);
    }
}
