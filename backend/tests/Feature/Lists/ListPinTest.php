<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\PackingListMember;
use App\Models\PackingListPin;
use App\Models\User;
use App\Services\ListChangeNotifier;

/**
 * API-86 ピン留めする・API-87 外す と、API-05 でピン留めしたリストを先頭に並べる（F-44、SC-05、D-218・C-03）。
 */
class ListPinTest extends ListApiTestCase
{
    private User $user;

    private PackingList $a;

    private PackingList $b;

    private PackingList $c;

    protected function setUp(): void
    {
        parent::setUp();

        $this->user = User::factory()->create();
        // 作った順は a → b → c、更新が新しい順は b → c → a
        $this->a = PackingList::factory()->for($this->user)->create([
            'created_at' => now()->subDays(3),
            'updated_at' => now()->subDays(3),
        ]);
        $this->b = PackingList::factory()->for($this->user)->create([
            'created_at' => now()->subDays(2),
            'updated_at' => now()->subHour(),
        ]);
        $this->c = PackingList::factory()->for($this->user)->create([
            'created_at' => now()->subDay(),
            'updated_at' => now()->subDay(),
        ]);
    }

    /**
     * テストでは同じアプリで続けて送るので、前の送信で読んだ本人（並び順を含む）を使い回さないよう読み直させる。
     */
    protected function actingAsUser(User $user): static
    {
        $this->app['auth']->forgetGuards();

        return parent::actingAsUser($user);
    }

    /**
     * @return list<int>
     */
    private function indexIds(?User $user = null): array
    {
        $response = $this->actingAsUser($user ?? $this->user)->getJson('/api/lists')->assertOk();

        return array_column($response->json('data'), 'id');
    }

    /**
     * @return array<int, bool>
     */
    private function pinnedFlags(?User $user = null): array
    {
        $response = $this->actingAsUser($user ?? $this->user)->getJson('/api/lists')->assertOk();

        return array_column($response->json('data'), 'is_pinned', 'id');
    }

    private function pin(PackingList $list, ?User $user = null): void
    {
        $this->actingAsUser($user ?? $this->user)->putJson("/api/lists/{$list->id}/pin")->assertNoContent();
    }

    private function unpin(PackingList $list, ?User $user = null): void
    {
        $this->actingAsUser($user ?? $this->user)->deleteJson("/api/lists/{$list->id}/pin")->assertNoContent();
    }

    private function addMember(User $user, PackingList $list): PackingListMember
    {
        return $list->members()->create(['user_id' => $user->id]);
    }

    public function test_ピン留めしたリストは先頭に出て印が付き、外すと並び順の位置に戻る(): void
    {
        $this->assertSame([$this->b->id, $this->c->id, $this->a->id], $this->indexIds());
        $this->assertSame([$this->b->id => false, $this->c->id => false, $this->a->id => false], $this->pinnedFlags());

        $this->pin($this->a);

        $this->assertSame([$this->a->id, $this->b->id, $this->c->id], $this->indexIds());
        $this->assertSame([$this->a->id => true, $this->b->id => false, $this->c->id => false], $this->pinnedFlags());

        $this->unpin($this->a);

        $this->assertSame([$this->b->id, $this->c->id, $this->a->id], $this->indexIds());
        $this->assertSame(0, PackingListPin::count());
    }

    public function test_ピン留めしたリストどうし・ほかのリストどうしは選んだ並び順に従う(): void
    {
        $this->pin($this->a);
        $this->pin($this->c);

        // 更新が新しい順：ピン留めの c → a、ほかの b
        $this->assertSame([$this->c->id, $this->a->id, $this->b->id], $this->indexIds());

        $cases = [
            'updated_oldest' => [$this->a, $this->c, $this->b],
            'created_newest' => [$this->c, $this->a, $this->b],
            'created_oldest' => [$this->a, $this->c, $this->b],
        ];
        foreach ($cases as $sort => $expected) {
            $this->actingAsUser($this->user)->putJson('/api/me/list-sort', ['list_sort' => $sort])->assertNoContent();
            $this->assertSame(array_map(fn (PackingList $list) => $list->id, $expected), $this->indexIds(), $sort);
        }
    }

    public function test_手動で並べ替えでもピン留めしたリストを先頭に出し、外すと手動の位置に戻る(): void
    {
        $this->actingAsUser($this->user)->putJson('/api/me/list-sort', ['list_sort' => 'custom'])->assertNoContent();
        // 手動の位置は a → b → c
        $this->actingAsUser($this->user)
            ->putJson('/api/me/list-order', ['list_ids' => [$this->a->id, $this->b->id, $this->c->id]])
            ->assertNoContent();

        $this->pin($this->c);
        $this->assertSame([$this->c->id, $this->a->id, $this->b->id], $this->indexIds());

        // ピン留めしたリストを、ほかのリストの間に入れた順で送っても、先頭にまとめて出す
        $this->actingAsUser($this->user)
            ->putJson('/api/me/list-order', ['list_ids' => [$this->b->id, $this->c->id, $this->a->id]])
            ->assertNoContent();
        $this->assertSame([$this->c->id, $this->b->id, $this->a->id], $this->indexIds());

        $this->unpin($this->c);
        $this->assertSame([$this->b->id, $this->c->id, $this->a->id], $this->indexIds());
    }

    public function test_手動で並べ替えに切り替えても、ピン留めは先頭のまま始まる(): void
    {
        $this->pin($this->a);

        $this->actingAsUser($this->user)->putJson('/api/me/list-sort', ['list_sort' => 'custom'])->assertNoContent();

        $this->assertSame([$this->a->id, $this->b->id, $this->c->id], $this->indexIds());
    }

    public function test_送り直しても1行のままで、ピン留めしていないリストを外しても成功する(): void
    {
        $this->pin($this->a);
        $this->pin($this->a);
        $this->assertSame(1, PackingListPin::where('packing_list_id', $this->a->id)->count());

        $this->unpin($this->b);
        $this->unpin($this->a);
        $this->unpin($this->a);
        $this->assertSame(0, PackingListPin::count());
    }

    public function test_リストの更新日時は変えず、共同編集にも配信しない(): void
    {
        $notified = [];
        $this->app->instance(ListChangeNotifier::class, new class($notified) extends ListChangeNotifier
        {
            /**
             * @param  list<int>  $notified
             */
            public function __construct(private array &$notified) {}

            public function notify(int $listId, ?string $socketId = null): void
            {
                $this->notified[] = $listId;
            }
        });
        $this->addMember(User::factory()->create(), $this->a);
        $before = $this->a->fresh()->updated_at;

        $this->pin($this->a);
        $this->unpin($this->a);

        $this->assertEquals($before, $this->a->fresh()->updated_at);
        $this->assertSame([], $notified);
    }

    public function test_共同編集のリストのピン留めは人ごとで、ほかのメンバーの一覧は変えない(): void
    {
        $member = User::factory()->create();
        $this->addMember($member, $this->a);
        $own = PackingList::factory()->for($member)->create(['updated_at' => now()]);

        // メンバーも参加しているリストをピン留めできる
        $this->pin($this->a, $member);

        $this->assertSame([$this->a->id, $own->id], $this->indexIds($member));
        $this->assertSame([$this->a->id => true, $own->id => false], $this->pinnedFlags($member));
        // 所有者の一覧は今までどおりで、印も付かない
        $this->assertSame([$this->b->id, $this->c->id, $this->a->id], $this->indexIds());
        $this->assertFalse($this->pinnedFlags()[$this->a->id]);

        // 所有者がピン留めしても、メンバーのピン留めは別
        $this->pin($this->a);
        $this->unpin($this->a, $member);
        $this->assertSame([$this->a->id, $this->b->id, $this->c->id], $this->indexIds());
        $this->assertSame([$own->id, $this->a->id], $this->indexIds($member));
    }

    public function test_共同編集から抜けた・外されたリストのピン留めは消え、もう一度参加してもピン留めしていない(): void
    {
        $owner = User::factory()->create();
        $shared = PackingList::factory()->for($owner)->create(['updated_at' => now()->subWeek()]);
        $this->addMember($this->user, $shared);
        $this->pin($shared);
        $this->pin($shared, $owner);

        // API-60：自分で抜ける。D-260：元に戻せる間は残し、次の日の0時の整理で消す。所有者のピン留めは残る
        $this->actingAsUser($this->user)->deleteJson("/api/lists/{$shared->id}/membership")->assertNoContent();
        $this->assertTrue(PackingListPin::where('user_id', $this->user->id)->exists());
        $this->purgeTrash();
        $this->assertFalse(PackingListPin::where('user_id', $this->user->id)->exists());
        $this->assertTrue(PackingListPin::where('user_id', $owner->id)->exists());

        // もう一度参加すると、ピン留めしていないリストとして出る。ピン留めして、API-59 で外される
        $member = $this->addMember($this->user, $shared);
        $this->assertSame([$this->b->id, $this->c->id, $this->a->id, $shared->id], $this->indexIds());
        $this->pin($shared);
        $this->actingAsUser($owner)->deleteJson("/api/lists/{$shared->id}/members/{$member->id}")->assertNoContent();

        $this->assertFalse(PackingListPin::where('user_id', $this->user->id)->exists());
        $this->assertSame([$this->b->id, $this->c->id, $this->a->id], $this->indexIds());
    }

    public function test_リストを削除するとピン留めも消える(): void
    {
        $this->pin($this->b);

        $this->actingAsUser($this->user)->deleteJson("/api/lists/{$this->b->id}")->assertNoContent();
        // D-260：元に戻せる間は残し、次の日の0時の整理でリストと一緒に消える
        $this->assertSame(1, PackingListPin::count());
        $this->purgeTrash();

        $this->assertSame(0, PackingListPin::count());
    }

    public function test_見られないリストは404で、何も残さない(): void
    {
        $others = PackingList::factory()->create();

        foreach (['putJson', 'deleteJson'] as $method) {
            $this->actingAsUser($this->user)->{$method}("/api/lists/{$others->id}/pin")
                ->assertNotFound()->assertJsonPath('code', 'not_found');
            $this->actingAsUser($this->user)->{$method}('/api/lists/999999/pin')
                ->assertNotFound()->assertJsonPath('code', 'not_found');
        }

        $this->assertSame(0, PackingListPin::count());
    }

    public function test_本文の項目は受け取らない(): void
    {
        $this->actingAsUser($this->user)
            ->putJson("/api/lists/{$this->a->id}/pin", ['user_id' => 1])
            ->assertUnprocessable()
            ->assertJsonPath('code', 'validation_error')
            ->assertJsonPath('errors.user_id.0', 'この項目は送信できません。');
        $this->assertSame(0, PackingListPin::count());

        $this->pin($this->a);
        $this->actingAsUser($this->user)
            ->deleteJson("/api/lists/{$this->a->id}/pin", ['is_pinned' => false])
            ->assertUnprocessable()
            ->assertJsonPath('errors.is_pinned.0', 'この項目は送信できません。');
        $this->assertSame(1, PackingListPin::count());
    }

    public function test_ログインしていなければ401、メール未認証なら403(): void
    {
        $this->putJson("/api/lists/{$this->a->id}/pin")->assertUnauthorized();
        $this->deleteJson("/api/lists/{$this->a->id}/pin")->assertUnauthorized();

        $unverified = User::factory()->unverified()->create();
        $list = PackingList::factory()->for($unverified)->create();
        $this->actingAsUser($unverified)->putJson("/api/lists/{$list->id}/pin")
            ->assertForbidden()->assertJsonPath('code', 'email_not_verified');
        $this->actingAsUser($unverified)->deleteJson("/api/lists/{$list->id}/pin")
            ->assertForbidden()->assertJsonPath('code', 'email_not_verified');
        $this->assertSame(0, PackingListPin::count());
    }
}
