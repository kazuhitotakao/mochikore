<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\User;

/**
 * 写真の読み取りの入口を出す印（can_use_ai、API-04・07、F-53・D-305・D-309）。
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

    /**
     * 本人の情報（API-04）と、所有者・メンバーが見るリストの内容（API-07）が、どれも同じ値を返すこと。
     */
    private function assertCanUseAi(bool $expected): void
    {
        $owner = User::factory()->create();
        $member = User::factory()->create();
        $list = PackingList::factory()->for($owner)->create();
        $list->members()->create(['user_id' => $member->id]);

        foreach ([$owner, $member] as $user) {
            // 同じテストの中で人を替えるので、前の人を覚えたままにしない
            $this->app['auth']->forgetGuards();
            $this->actingAsUser($user);

            $this->getJson('/api/me')->assertOk()->assertJsonPath('data.can_use_ai', $expected);
            $this->getJson("/api/lists/{$list->id}")->assertOk()->assertJsonPath('data.can_use_ai', $expected);
        }
    }
}
