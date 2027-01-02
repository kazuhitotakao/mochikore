<?php

namespace Tests\Feature;

use App\Models\PackingList;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/**
 * D-41：公開先の Web サーバー（Caddy）のログの設定。テストでは Web サーバーを動かさないので、
 * 合言葉・利用者のIP・リンクの文字をログに残す設定に戻っていないかを、Caddyfile の中身で確かめる。
 */
class CaddyfileLogTest extends TestCase
{
    public function test_通信のたびにヘッダーを書く細かいログを出さない(): void
    {
        preg_match_all('/^\s*level (\w+)$/m', $this->logSettings(), $levels);

        $this->assertSame(['INFO'], $levels[1]);
    }

    public function test_エラーの行に、合言葉と利用者の接続元が入るヘッダーを残さない(): void
    {
        $this->assertMatchesRegularExpression('/^\s*request>headers delete$/m', $this->logSettings());
    }

    #[DataProvider('secretUrls')]
    public function test_エラーの行で、リンクの文字と署名を伏せる(callable $makeUrl): void
    {
        $this->assertSame(1, preg_match('/^\s*request>uri regexp "(.+)" "REDACTED"$/m', $this->logSettings(), $filter));

        [$url, $secrets] = $makeUrl();
        $logged = preg_replace('/'.$filter[1].'/', 'REDACTED', $url);

        foreach ($secrets as $secret) {
            $this->assertStringContainsString($secret, $url);
            $this->assertStringNotContainsString($secret, $logged);
        }
    }

    /**
     * @return array<string, array{callable(): array{string, list<string>}}>
     */
    public static function secretUrls(): array
    {
        $signedUrl = function (string $route, string $hash): array {
            $url = URL::temporarySignedRoute($route, now()->addHour(), ['id' => 1, 'hash' => $hash], absolute: false);
            parse_str((string) parse_url($url, PHP_URL_QUERY), $query);

            return [$url, [$hash, $query['signature']]];
        };

        return [
            '限定公開のリンク' => [function () {
                $token = Str::random(PackingList::SHARE_TOKEN_LENGTH);

                return ["/api/shared/lists/{$token}/copy", [$token]];
            }],
            '招待リンク' => [function () {
                $token = Str::random(PackingList::INVITE_TOKEN_LENGTH);

                return ["/api/invites/{$token}/join", [$token]];
            }],
            'メール認証のリンク' => [fn () => $signedUrl('verification.verify', sha1('user@example.com'))],
            'メール変更のリンク' => [fn () => $signedUrl('email-change.confirm', hash('sha256', 'new@example.com'))],
        ];
    }

    private function logSettings(): string
    {
        $caddyfile = (string) file_get_contents(base_path('Caddyfile'));
        $this->assertSame(1, preg_match('/^\tlog \{$(.*?)^\t\}$/ms', $caddyfile, $matches));

        return $matches[1];
    }
}
