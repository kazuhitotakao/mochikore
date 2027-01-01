<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\User;
use Illuminate\Support\Arr;
use PHPUnit\Framework\Attributes\DataProvider;

/**
 * 写真の読み取りの入口を出す印（can_use_ai、API-04・07、F-53・D-305・D-309）と、使える人・上限・モデルの設定。
 */
class PhotoReadingAccessTest extends ListApiTestCase
{
    public function test_設定していなければ、使えないと返す(): void
    {
        foreach ([null, ''] as $reader) {
            config(['photo_reading.reader' => $reader]);

            $this->assertCanUseAi(false);
        }
    }

    public function test_仮の読み取りにすると、開発とテストの環境では使えると返す(): void
    {
        config(['photo_reading.reader' => 'fake']);

        foreach (['local', 'testing'] as $environment) {
            $this->app->detectEnvironment(fn () => $environment);

            $this->assertCanUseAi(true);
        }
    }

    public function test_本番では、仮の読み取りを設定しても使えないと返す(): void
    {
        // 見本の項目を、本物の読み取り結果として利用者に出さない
        config(['photo_reading.reader' => 'fake']);

        foreach (['production', 'staging'] as $environment) {
            $this->app->detectEnvironment(fn () => $environment);

            $this->assertCanUseAi(false);
        }
    }

    public function test_本物の読み取りは、キーと単価がそろっていれば、本番でも使えると返す(): void
    {
        config(['photo_reading.reader' => 'anthropic', 'ai.providers.anthropic.key' => 'test-anthropic-key']);

        foreach (['testing', 'production'] as $environment) {
            $this->app->detectEnvironment(fn () => $environment);

            $this->assertCanUseAi(true);
        }
    }

    public function test_本物の読み取りのキーか単価がなければ、使えないと返す(): void
    {
        config(['photo_reading.reader' => 'anthropic', 'ai.providers.anthropic.key' => 'test-anthropic-key']);

        // 単価が分からないまま使うと、月の上限（D-309）が効かない
        foreach ([
            ['ai.providers.anthropic.key', null],
            ['ai.providers.anthropic.key', ''],
            ['photo_reading.yen_per_usd', null],
            ['photo_reading.models.normal.input_usd', null],
            ['photo_reading.models.detailed.output_usd', null],
        ] as [$name, $missing]) {
            $before = config($name);
            config([$name => $missing]);

            $this->assertCanUseAi(false);

            config([$name => $before]);
        }
        $this->assertCanUseAi(true);
    }

    public function test_仮の読み取りの印は、仮の読み取りを使える人にだけ返す(): void
    {
        config(['ai.providers.anthropic.key' => 'test-anthropic-key']);
        $allowed = $this->photoReadingUser();
        $other = User::factory()->create();

        // 画面は、この印があるときだけ「写真は外部へ送りません」と出す（SC-22-2）。本物のAIのときは返さない
        foreach ([['fake', $allowed, true], ['anthropic', $allowed, false], ['fake', $other, false]] as [$reader, $user, $expected]) {
            config(['photo_reading.reader' => $reader]);
            $list = PackingList::factory()->for($user)->create();
            $this->app['auth']->forgetGuards();
            $this->actingAsUser($user);

            foreach (['/api/me', "/api/lists/{$list->id}"] as $url) {
                $data = $this->getJson($url)->assertOk()->json('data');

                $this->assertSame($expected ? ['is_fake_ai' => true] : [], Arr::only($data, 'is_fake_ai'));
            }
        }
    }

    public function test_知らない種類の読み取りは、使えないと返す(): void
    {
        config(['photo_reading.reader' => 'unknown']);

        $this->assertCanUseAi(false);
    }

    public function test_許可した本人にだけ、使えると返す(): void
    {
        config(['photo_reading.reader' => 'fake']);
        $owner = User::factory()->create();
        $member = User::factory()->create();
        $list = PackingList::factory()->for($owner)->create();
        $list->members()->create(['user_id' => $member->id]);

        // D-309：同じリストを使っていても、許可は人ごとに見る
        foreach ([[[$owner], true, false], [[$member], false, true], [[$owner, $member], true, true], [[], false, false]] as [$allowed, $forOwner, $forMember]) {
            $this->allowPhotoReading(...$allowed);

            $this->assertCanUseAiFor($owner, $list, $forOwner);
            $this->assertCanUseAiFor($member, $list, $forMember);
        }
    }

    /**
     * @param  list<int>  $ids
     */
    #[DataProvider('settings')]
    public function test_環境変数から、使える人と上限を読む(?string $users, ?string $daily, ?string $monthly, array $ids, int $dailyLimit, int $monthlyLimit): void
    {
        $config = $this->configWith(['AI_ALLOWED_USER_IDS' => $users, 'AI_DAILY_LIMIT_PER_USER' => $daily, 'AI_MONTHLY_LIMIT_YEN' => $monthly]);

        $this->assertSame($ids, array_values($config['allowed_user_ids']));
        $this->assertSame($dailyLimit, $config['daily_limit_per_user']);
        $this->assertSame($monthlyLimit, $config['monthly_limit_yen']);
    }

    /**
     * @return array<string, array{string|null, string|null, string|null, list<int>, int, int}>
     */
    public static function settings(): array
    {
        return [
            '設定していない' => [null, null, null, [], 20, 100],
            '空欄' => ['', '', '', [], 20, 100],
            '1人' => ['12', '5', '300', [12], 5, 300],
            '空白と余分なカンマ' => [' 12, 34 ,,56,', '20', '100', [12, 34, 56], 20, 100],
            // 書き間違いで、別の人や全員が使えるようにならない
            '番号でないもの' => ['*,all,1e3,-5,a12,12', 'なし', 'なし', [12], 0, 0],
            '0は止める' => ['12', '0', '0', [12], 0, 0],
        ];
    }

    /**
     * @param  array<string, string|null>  $values
     * @param  array{string, float|null, float|null}  $normal
     */
    #[DataProvider('models')]
    public function test_環境変数から、モデル・単価・為替を読む(array $values, array $normal, ?float $yenPerUsd): void
    {
        $config = $this->configWith([
            'AI_PHOTO_MODEL' => null, 'AI_PHOTO_INPUT_USD' => null, 'AI_PHOTO_OUTPUT_USD' => null, 'AI_USD_JPY' => null, ...$values,
        ]);

        $this->assertSame($normal, array_values($config['models']['normal']));
        $this->assertSame(['name' => 'claude-sonnet-5-6', 'input_usd' => 2.0, 'output_usd' => 10.0], $config['models']['detailed']);
        $this->assertSame($yenPerUsd, $config['yen_per_usd']);
    }

    /**
     * @return array<string, array{array<string, string>, array{string, float|null, float|null}, float|null}>
     */
    public static function models(): array
    {
        $default = ['claude-haiku-5-5', 0.1, 0.5];

        return [
            '設定していない' => [[], $default, 165.0],
            '空欄' => [['AI_PHOTO_MODEL' => '', 'AI_PHOTO_INPUT_USD' => '', 'AI_PHOTO_OUTPUT_USD' => '', 'AI_USD_JPY' => ''], $default, 165.0],
            'モデルと単価を変える' => [['AI_PHOTO_MODEL' => 'claude-next', 'AI_PHOTO_INPUT_USD' => '1.5', 'AI_PHOTO_OUTPUT_USD' => '6'], ['claude-next', 1.5, 6.0], 165.0],
            // 前のモデルの単価で、少なく数えない
            'モデルだけを変える' => [['AI_PHOTO_MODEL' => 'claude-next'], ['claude-next', null, null], 165.0],
            '単価と為替だけを変える' => [['AI_PHOTO_INPUT_USD' => '0.2', 'AI_USD_JPY' => '170.5'], ['claude-haiku-5-5', 0.2, 0.5], 170.5],
            '数でない・0の単価と為替' => [['AI_PHOTO_INPUT_USD' => '0', 'AI_PHOTO_OUTPUT_USD' => 'なし', 'AI_USD_JPY' => '-1'], ['claude-haiku-5-5', null, null], null],
        ];
    }

    /**
     * 環境変数を替えて、設定ファイルを読み直す。null は「設定していない」。
     *
     * @param  array<string, string|null>  $values
     * @return array<string, mixed>
     */
    private function configWith(array $values): array
    {
        $server = $_SERVER;
        $env = $_ENV;
        try {
            foreach ($values as $name => $value) {
                unset($_SERVER[$name], $_ENV[$name]);
                putenv($name);
                if ($value !== null) {
                    $_SERVER[$name] = $value;
                }
            }

            return require config_path('photo_reading.php');
        } finally {
            $_SERVER = $server;
            $_ENV = $env;
            foreach (array_keys($values) as $name) {
                putenv("{$name}=");
            }
        }
    }

    /**
     * 許可した人の、本人の情報（API-04）と、所有者・メンバーが見るリストの内容（API-07）が、どれも同じ値を返すこと。
     */
    private function assertCanUseAi(bool $expected): void
    {
        $owner = User::factory()->create();
        $member = User::factory()->create();
        $list = PackingList::factory()->for($owner)->create();
        $list->members()->create(['user_id' => $member->id]);
        $this->allowPhotoReading($owner, $member);

        foreach ([$owner, $member] as $user) {
            $this->assertCanUseAiFor($user, $list, $expected);
        }
    }

    private function assertCanUseAiFor(User $user, PackingList $list, bool $expected): void
    {
        // 同じテストの中で人を替えるので、前の人を覚えたままにしない
        $this->app['auth']->forgetGuards();
        $this->actingAsUser($user);

        $this->getJson('/api/me')->assertOk()->assertJsonPath('data.can_use_ai', $expected);
        $this->getJson("/api/lists/{$list->id}")->assertOk()->assertJsonPath('data.can_use_ai', $expected);
    }
}
