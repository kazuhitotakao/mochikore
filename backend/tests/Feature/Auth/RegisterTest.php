<?php

namespace Tests\Feature\Auth;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class RegisterTest extends TestCase
{
    use RefreshDatabase;

    public function test_メールアドレス・パスワード・表示名で登録でき、トークンと本人情報が返る(): void
    {
        $this->freezeTime();

        $response = $this->postJson('/api/register', [
            'email' => 'new@example.com',
            'password' => 'password1!',
            // V-27・C-01：前後の空白は標準どおり削ってから保存する
            'display_name' => "\u{3000} たろう\t",
        ]);

        $response->assertCreated()
            ->assertJsonStructure(['data' => ['token', 'user' => ['id', 'email', 'email_verified_at', 'display_name', 'pending_email']]])
            ->assertJsonMissingPath('data.user.name')
            ->assertJsonPath('data.user.email', 'new@example.com')
            ->assertJsonPath('data.user.email_verified_at', null)
            ->assertJsonPath('data.user.display_name', 'たろう')
            ->assertJsonPath('data.user.pending_email', null);

        $user = User::where('email', 'new@example.com')->firstOrFail();
        $this->assertSame('たろう', $user->display_name);

        // D-78：登録でもトークンを発行し、期限判定用の2つの日時を同時に記録する
        $this->assertDatabaseHas('personal_access_tokens', [
            'tokenable_id' => $user->id,
            'first_login_at' => now()->toDateTimeString(),
            'last_activity_at' => now()->toDateTimeString(),
        ]);

        $this->withToken($response->json('data.token'))
            ->getJson('/api/me')
            ->assertOk()
            ->assertJsonPath('data.id', $user->id);
    }

    public function test_招待リンクから登録すると、招待リンクの文字を覚えるが応答には出さない(): void
    {
        // D-121：メール認証の後に、共同編集への招待（SC-19）へ進めるために覚える。
        // 招待が今も使えるかは認証のとき（API-23）に確かめるので、ここでは存在しない招待でも登録できる
        $token = str_repeat('a1B2', 8);

        $this->postJson('/api/register', [
            'email' => 'invited@example.com',
            'password' => 'Test123!',
            'display_name' => 'たろう',
            'invite_token' => $token,
        ])->assertCreated()->assertJsonMissingPath('data.user.pending_invite_token');

        $this->assertSame($token, User::where('email', 'invited@example.com')->sole()->pending_invite_token);

        // 付けない・null のときは覚えない
        $this->postJson('/api/register', ['email' => 'plain@example.com', 'password' => 'Test123!', 'display_name' => 'たろう'])->assertCreated();
        $this->postJson('/api/register', ['email' => 'null@example.com', 'password' => 'Test123!', 'invite_token' => null, 'display_name' => 'たろう'])->assertCreated();
        $this->assertNull(User::where('email', 'plain@example.com')->sole()->pending_invite_token);
        $this->assertNull(User::where('email', 'null@example.com')->sole()->pending_invite_token);
    }

    #[DataProvider('invalidInviteTokens')]
    public function test_形の違う招待リンクの文字では登録しない(mixed $inviteToken): void
    {
        $this->postJson('/api/register', [
            'email' => 'invited@example.com',
            'password' => 'Test123!',
            'display_name' => 'たろう',
            'invite_token' => $inviteToken,
        ])->assertUnprocessable()
            ->assertJsonPath('code', 'validation_error')
            ->assertJsonPath('errors.invite_token.0', '招待リンクが正しくありません。招待リンクを開き直してください。');

        $this->assertDatabaseMissing('users', ['email' => 'invited@example.com']);
    }

    /**
     * @return array<string, array{mixed}>
     */
    public static function invalidInviteTokens(): array
    {
        return [
            '31文字' => [str_repeat('a', 31)],
            '33文字' => [str_repeat('a', 33)],
            '記号入り' => [str_repeat('a', 31).'/'],
            '数値' => [12345],
            '配列' => [[str_repeat('a', 32)]],
        ];
    }

    public function test_登録済みのアドレスでは登録せず、決めた文言で案内する(): void
    {
        User::factory()->create(['email' => 'taken@example.com']);

        $this->postJson('/api/register', [
            'email' => 'taken@example.com',
            'password' => 'password1!',
            'display_name' => 'たろう',
        ])
            ->assertUnprocessable()
            ->assertExactJson([
                'message' => 'このメールアドレスはすでに登録されています。ログインするか、パスワードを再設定してください。',
                'code' => 'email_already_registered',
            ]);

        $this->assertDatabaseCount('users', 1);
    }

    public function test_メールアドレスは標準の変換で前後の空白を除き、英字を小文字にして保存する(): void
    {
        // C-01：導入版の標準（TrimStrings）は、NBSP・ゼロ幅スペース・全角スペースなども前後から削る
        $this->postJson('/api/register', [
            'email' => "\u{200B}\u{00A0}\u{3000} User@Example.COM\t\r\n\u{FEFF}",
            'password' => 'password1!',
            'display_name' => 'たろう',
        ])
            ->assertCreated()
            ->assertJsonPath('data.user.email', 'user@example.com');

        $this->assertDatabaseHas('users', ['email' => 'user@example.com']);
    }

    public function test_大文字と小文字だけが違うアドレスは登録済みとして扱う(): void
    {
        User::factory()->create(['email' => 'user@example.com']);

        $this->postJson('/api/register', [
            'email' => 'USER@example.com',
            'password' => 'password1!',
            'display_name' => 'たろう',
        ])
            ->assertUnprocessable()
            ->assertJsonPath('code', 'email_already_registered');

        $this->assertDatabaseCount('users', 1);
    }

    #[DataProvider('invalidEmails')]
    public function test_条件に合わないメールアドレスは1項目1文の入力エラーになる(mixed $email, string $message): void
    {
        $this->postJson('/api/register', [
            'email' => $email,
            'password' => 'password1!',
            'display_name' => 'たろう',
        ])
            ->assertUnprocessable()
            ->assertJsonPath('code', 'validation_error')
            ->assertJsonPath('errors.email', [$message]);

        $this->assertDatabaseCount('users', 0);
    }

    /**
     * V-01・C-04の確認例
     *
     * @return array<string, array{mixed, string}>
     */
    public static function invalidEmails(): array
    {
        return [
            '空欄' => ['', 'メールアドレスを入力してください。'],
            // 標準で空文字になり、さらにnullになるので必須のエラーにする
            '空白だけ' => [" \u{3000}\t\u{00A0}\u{200B}", 'メールアドレスを入力してください。'],
            'null' => [null, 'メールアドレスを入力してください。'],
            '文字列でない' => [12345, 'メールアドレスを文字で入力してください。'],
            '形式違い' => ['abc', '正しいメールアドレスを入力してください。'],
            // email:rfc は通すが、メールを送る部品が受け取らない（登録だけ済んで確認メールを送れなくなる）
            'かっこの注釈つき' => ['a(memo)@example.com', '正しいメールアドレスを入力してください。'],
            '途中にタブ' => ["a\t@example.com", '正しいメールアドレスを入力してください。'],
            '256文字' => [str_repeat('a', 244).'@example.com', 'メールアドレスは255文字以内で入力してください。'],
        ];
    }

    #[DataProvider('unusualEmails')]
    public function test_珍しい形でも、メールを送れるアドレスなら登録できる(string $email): void
    {
        $this->postJson('/api/register', ['email' => $email, 'password' => 'password1!', 'display_name' => 'たろう'])
            ->assertCreated();

        $this->assertDatabaseHas('users', ['email' => $email]);
    }

    /**
     * V-01：注釈つきを断るときに、正しいアドレスまで断らない
     *
     * @return array<string, array{string}>
     */
    public static function unusualEmails(): array
    {
        return [
            '記号' => ["o'brien+list_a-b@example.co.jp"],
            '引用符の中のかっこ' => ['"a(b)"@example.com'],
            '日本語のドメイン' => ['a@日本語.jp'],
        ];
    }

    #[DataProvider('invalidPasswords')]
    public function test_条件に合わないパスワードは1項目1文の入力エラーになる(mixed $password, string $message): void
    {
        $this->postJson('/api/register', [
            'email' => 'new@example.com',
            'password' => $password,
            'display_name' => 'たろう',
        ])
            ->assertUnprocessable()
            ->assertJsonPath('code', 'validation_error')
            ->assertJsonPath('errors.password', [$message]);

        $this->assertDatabaseCount('users', 0);
    }

    /**
     * V-02・C-04の確認例
     *
     * @return array<string, array{mixed, string}>
     */
    public static function invalidPasswords(): array
    {
        $rule = 'パスワードは空白を含めず、半角の英字・数字・記号で8〜72文字にしてください。';

        return [
            '空欄' => ['', 'パスワードを入力してください。'],
            // パスワードは削らないが、Laravel標準のrequiredは半角スペース・タブ・改行だけの文字列を未入力とみなす
            '半角スペースだけ' => ['   ', 'パスワードを入力してください。'],
            '全角スペースだけ' => ["\u{3000}", $rule],
            '文字列でない' => [12345678, 'パスワードを文字で入力してください。'],
            '7文字' => ['pass12!', $rule],
            '73文字' => [str_repeat('a', 73), $rule],
            '全角文字' => ['ぱすわーど12345', $rule],
            '途中の空白' => ['pass word1', $rule],
            // パスワードは標準の空白削除の対象外なので、前後の空白も削らずに入力エラーにする
            '前後の空白' => [' password1 ', $rule],
            '前後のNBSP' => ["\u{00A0}password1\u{00A0}", $rule],
            '前後のゼロ幅スペース' => ["\u{200B}password1", $rule],
            '改行' => ["password1\n", $rule],
            'タブ' => ["\tpassword1", $rule],
        ];
    }

    #[DataProvider('invalidDisplayNames')]
    public function test_条件に合わない表示名は1項目1文の入力エラーになる(mixed $displayName, string $message): void
    {
        $this->postJson('/api/register', [
            'email' => 'new@example.com',
            'password' => 'password1!',
            'display_name' => $displayName,
        ])
            ->assertUnprocessable()
            ->assertJsonPath('code', 'validation_error')
            ->assertJsonPath('errors.display_name', [$message]);

        $this->assertDatabaseCount('users', 0);
    }

    public function test_表示名を送らなければ登録しない(): void
    {
        // D-127：表示名は会員登録で必ず入れる
        $this->postJson('/api/register', ['email' => 'new@example.com', 'password' => 'password1!'])
            ->assertUnprocessable()
            ->assertJsonPath('errors.display_name', ['表示名を入力してください。']);

        $this->assertDatabaseCount('users', 0);
    }

    /**
     * V-27・C-04の確認例
     *
     * @return array<string, array{mixed, string}>
     */
    public static function invalidDisplayNames(): array
    {
        return [
            '空欄' => ['', '表示名を入力してください。'],
            '空白だけ' => [" \u{3000}\t", '表示名を入力してください。'],
            'null' => [null, '表示名を入力してください。'],
            '21文字' => [str_repeat('あ', 21), '表示名は20文字以内で入力してください。'],
            '途中の改行' => ["たろ\nう", '表示名は改行せずに入力してください。'],
            '途中のタブ' => ["たろ\tう", '表示名は改行せずに入力してください。'],
            '数値' => [123, '表示名を文字で入力してください。'],
            '配列' => [['たろう'], '表示名を文字で入力してください。'],
        ];
    }

    public function test_表示名は20文字・絵文字・ほかの人と同じ名前でも登録できる(): void
    {
        // V-27：同じ名前を許す。本名でなくニックネームでよいので、だれかと重なっても断らない
        User::factory()->create(['display_name' => 'おかあさん']);
        $names = [str_repeat('あ', 20), 'たろう🍙', 'おかあさん'];

        foreach ($names as $i => $name) {
            $this->postJson('/api/register', ['email' => "user{$i}@example.com", 'password' => 'password1!', 'display_name' => $name])
                ->assertCreated()
                ->assertJsonPath('data.user.display_name', $name);
        }
        $this->assertSame(2, User::where('display_name', 'おかあさん')->count());
    }

    public function test_パスワードは8文字と72文字ちょうど・英字だけ・数字だけ・記号だけでも登録できる(): void
    {
        // V-02：文字種の組み合わせは求めない
        $passwords = ['Abc123!?', str_repeat('a', 72), 'abcdefgh', '12345678', '!@#$%^&*'];

        foreach ($passwords as $i => $password) {
            $this->postJson('/api/register', ['email' => "user{$i}@example.com", 'password' => $password, 'display_name' => 'たろう'])
                ->assertCreated();
        }
    }

    public function test_同じ接続元から1時間に11回目の登録は429になる(): void
    {
        for ($i = 1; $i <= 10; $i++) {
            $this->postJson('/api/register', [
                'email' => "user{$i}@example.com",
                'password' => 'password1!',
                'display_name' => 'たろう',
            ])->assertCreated();
        }

        $response = $this->postJson('/api/register', [
            'email' => 'user11@example.com',
            'password' => 'password1!',
            'display_name' => 'たろう',
        ]);

        $response->assertTooManyRequests()
            ->assertJsonPath('code', 'too_many_requests')
            ->assertJsonPath('message', 'しばらくしてから再度お試しください。');
        $this->assertGreaterThan(0, $response->json('retry_after'));
        $this->assertDatabaseMissing('users', ['email' => 'user11@example.com']);
    }
}
