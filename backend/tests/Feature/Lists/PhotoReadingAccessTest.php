<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\User;
use PHPUnit\Framework\Attributes\DataProvider;

/**
 * 写真の読み取りの入口を出す印（can_use_ai、API-04・07、F-53・D-305・D-309）と、使える人・上限の設定。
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
        $values = ['AI_ALLOWED_USER_IDS' => $users, 'AI_DAILY_LIMIT_PER_USER' => $daily, 'AI_MONTHLY_LIMIT_YEN' => $monthly];
        $before = $_SERVER;
        $beforeEnv = $_ENV;
        try {
            foreach ($values as $name => $value) {
                unset($_SERVER[$name], $_ENV[$name]);
                putenv($name);
                if ($value !== null) {
                    $_SERVER[$name] = $value;
                }
            }
            $config = require config_path('photo_reading.php');
        } finally {
            $_SERVER = $before;
            $_ENV = $beforeEnv;
            foreach (array_keys($values) as $name) {
                putenv("{$name}=");
            }
        }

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
