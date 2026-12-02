<?php
declare(strict_types=1);
namespace App;

final class Auth
{
    public static function publicUser(array $u): array
    {
        $expiry = Settings::int('password_expiry_days', 90);
        $expired = $u['password_changed_at'] && strtotime($u['password_changed_at']) < time() - $expiry * 86400;
        return ['id' => (int) $u['id'], 'login' => $u['login'], 'name' => $u['name'], 'role' => $u['role'], 'division' => $u['division'],
            'role_label' => Roles::label($u), 'must_change_password' => (bool) $u['must_change_password'] || $expired];
    }

    public static function login(Request $r): array
    {
        $login = $r->str('login', 60);
        $password = (string) $r->in('password', '');
        $u = Db::one('SELECT * FROM users WHERE login = ?', [$login]);
        $generic = new HttpError(401, 'Invalid login or password');
        if (!$u || !$u['active']) { Audit::log(null, 'Login failed', $login, 'Failed', 'Unknown or inactive user', $r->ip); throw $generic; }
        if ($u['locked_until'] && strtotime($u['locked_until']) > time()) {
            Audit::log($u, 'Login blocked (account locked)', $login, 'Denied', '', $r->ip);
            throw new HttpError(423, 'Account locked after repeated failed attempts. Try again later or ask the Super Admin to reset it.');
        }
        if (!password_verify($password, $u['password_hash'])) {
            $n = (int) $u['failed_attempts'] + 1;
            $lock = $n >= Settings::int('lockout_attempts', 5) ? date('Y-m-d H:i:s', time() + 60 * Settings::int('lockout_minutes', 30)) : null;
            Db::update('users', ['failed_attempts' => $lock ? 0 : $n, 'locked_until' => $lock], 'id = ?', [$u['id']]);
            Audit::log($u, 'Login failed', $login, 'Failed', $lock ? 'Account locked' : "Attempt $n", $r->ip);
            throw $generic;
        }
        Db::update('users', ['failed_attempts' => 0, 'locked_until' => null], 'id = ?', [$u['id']]);
        $token = bin2hex(random_bytes(32));
        Db::insert('sessions', ['user_id' => $u['id'], 'token_hash' => hash('sha256', $token), 'ip' => $r->ip, 'created_at' => Db::now(), 'last_seen_at' => Db::now()]);
        Audit::log($u, 'User login', '—', 'Success', 'Session started', $r->ip);
        return ['token' => $token, 'user' => self::publicUser($u), 'session_timeout_min' => Settings::int('session_timeout_min', 15)];
    }

    /** Resolves the bearer token; enforces inactivity timeout. */
    public static function authenticate(Request $r): array
    {
        if ($r->token === '') throw new HttpError(401, 'Not signed in');
        $s = Db::one('SELECT * FROM sessions WHERE token_hash = ? AND revoked = 0', [hash('sha256', $r->token)]);
        if (!$s) throw new HttpError(401, 'Session not valid – please sign in again');
        $timeout = Settings::int('session_timeout_min', 15) * 60;
        if (strtotime($s['last_seen_at']) < time() - $timeout) {
            Db::update('sessions', ['revoked' => 1], 'id = ?', [$s['id']]);
            throw new HttpError(401, 'Session timed out after inactivity – please sign in again');
        }
        $u = Db::one('SELECT * FROM users WHERE id = ? AND active = 1', [$s['user_id']]);
        if (!$u) throw new HttpError(401, 'User is inactive');
        Db::update('sessions', ['last_seen_at' => Db::now()], 'id = ?', [$s['id']]);
        $u['session_id'] = (int) $s['id'];
        return $u;
    }

    public static function logout(Request $r): array
    {
        Db::update('sessions', ['revoked' => 1], 'id = ?', [$r->user['session_id']]);
        Audit::log($r->user, 'User logout', '—', 'Success', '', $r->ip);
        return ['ok' => true];
    }

    public static function policyError(string $pw): ?string
    {
        $min = Settings::int('password_min_length', 12);
        if (mb_strlen($pw) < $min) return "Password must be at least $min characters";
        if (!preg_match('/[A-Z]/', $pw) || !preg_match('/[a-z]/', $pw) || !preg_match('/\d/', $pw) || !preg_match('/[^A-Za-z0-9]/', $pw))
            return 'Password needs upper and lower case letters, a digit and a special character';
        return null;
    }

    public static function changePassword(Request $r): array
    {
        $u = Db::one('SELECT * FROM users WHERE id = ?', [$r->user['id']]);
        if (!password_verify((string) $r->in('current', ''), $u['password_hash'])) throw new HttpError(422, 'Current password is incorrect');
        $new = (string) $r->in('new', '');
        if ($e = self::policyError($new)) throw new HttpError(422, $e);
        if (password_verify($new, $u['password_hash'])) throw new HttpError(422, 'New password must differ from the current one');
        Db::update('users', ['password_hash' => password_hash($new, PASSWORD_BCRYPT), 'must_change_password' => 0, 'password_changed_at' => Db::now()], 'id = ?', [$u['id']]);
        Audit::log($u, 'Password changed', $u['login'], 'Success', '', $r->ip);
        return ['ok' => true];
    }

    public static function temporaryPassword(): string
    {
        $chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
        $p = '';
        for ($i = 0; $i < 10; $i++) $p .= $chars[random_int(0, strlen($chars) - 1)];
        return $p . '@' . random_int(10, 99) . 'Aa';
    }
}

/** One-time passwords for COE approvals (two-factor). */
final class Otp
{
    public static function issue(array $user, string $purpose): array
    {
        if (Settings::get('otp_enabled', '1') !== '1') return ['otp_id' => null, 'disabled' => true];
        $code = (string) random_int(100000, 999999);
        $id = Db::insert('otp_codes', ['user_id' => $user['id'], 'purpose' => mb_substr($purpose, 0, 120), 'code_hash' => password_hash($code, PASSWORD_BCRYPT),
            'expires_at' => date('Y-m-d H:i:s', time() + 60 * Settings::int('otp_expiry_min', 5)), 'created_at' => Db::now()]);
        Notifier::sendOtp($user, $code, $purpose);
        $out = ['otp_id' => $id, 'sent_to' => self::mask($user['mobile'] ?? ''), 'expires_in_min' => Settings::int('otp_expiry_min', 5)];
        if (Config::get('otp_demo')) $out['demo_code'] = $code;
        return $out;
    }

    public static function verify(array $user, $otpId, string $code, string $ip): void
    {
        if (Settings::get('otp_enabled', '1') !== '1') return;
        $o = Db::one('SELECT * FROM otp_codes WHERE id = ? AND user_id = ?', [(int) $otpId, $user['id']]);
        if (!$o || $o['used_at'] || strtotime($o['expires_at']) < time()) throw new HttpError(422, 'OTP expired or not valid – request a new one');
        if ((int) $o['attempts'] >= 3) throw new HttpError(422, 'Too many wrong attempts – request a new OTP');
        if (!password_verify(trim($code), $o['code_hash'])) {
            Db::update('otp_codes', ['attempts' => (int) $o['attempts'] + 1], 'id = ?', [$o['id']]);
            Audit::log($user, 'Two-factor verification', $o['purpose'], 'Failed', 'Wrong OTP', $ip);
            throw new HttpError(422, 'Incorrect OTP. ' . (2 - (int) $o['attempts']) . ' attempt(s) left.');
        }
        Db::update('otp_codes', ['used_at' => Db::now()], 'id = ?', [$o['id']]);
        Audit::log($user, 'Two-factor verification', $o['purpose'], 'Success', '', $ip);
    }

    private static function mask(string $m): string { return $m ? str_repeat('•', max(0, strlen($m) - 4)) . substr($m, -4) : 'registered mobile'; }
}

/** Plug your SMS gateway / SMTP here. In demo mode the code is also written to storage/otp.log; nothing is written in production mode. */
final class Notifier
{
    public static function sendOtp(array $user, string $code, string $purpose): void
    {
        $dir = Config::get('log_dir');
        if (Config::get('otp_demo') && is_dir($dir) && is_writable($dir)) {
            @file_put_contents($dir . '/otp.log', date('c') . " user={$user['login']} purpose=\"$purpose\" code=$code\n", FILE_APPEND);
        }
    }
}
