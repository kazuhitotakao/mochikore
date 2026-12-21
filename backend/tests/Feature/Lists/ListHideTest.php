<?php

namespace Tests\Feature\Lists;

use App\Models\Category;
use App\Models\PackingList;
use App\Models\PackingListHide;
use App\Models\PackingListItem;
use App\Models\PackingListMember;
use App\Models\User;
use App\Services\ListChangeNotifier;

/**
 * API-88 一覧から非表示にする・API-89 一覧に戻す と、API-05 の is_hidden（F-46、SC-05、D-238・C-03）。
 */
class ListHideTest extends ListApiTestCase
{
    private User $user;

    private PackingList $a;

    private PackingList $b;

    private PackingList $c;

    protected function setUp(): void
    {
        parent::setUp();

        $this->user = User::factory()->create();
        // 更新が新しい順は b → c → a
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
     * API-05 の並びと、それぞれの is_hidden。
     *
     * @return array<int, bool>
     */
    private function hiddenFlags(?User $user = null): array
    {
        $response = $this->actingAsUser($user ?? $this->user)->getJson('/api/lists')->assertOk();

        return array_column($response->json('data'), 'is_hidden', 'id');
    }

    private function hide(PackingList $list, ?User $user = null): void
    {
        $this->actingAsUser($user ?? $this->user)->putJson("/api/lists/{$list->id}/hidden")->assertNoContent();
    }

    private function show(PackingList $list, ?User $user = null): void
    {
        $this->actingAsUser($user ?? $this->user)->deleteJson("/api/lists/{$list->id}/hidden")->assertNoContent();
    }

    private function addMember(User $user, PackingList $list): PackingListMember
    {
        return $list->members()->create(['user_id' => $user->id]);
    }

    public function test_非表示にしたリストも同じ位置で返して印を付け、戻すと印が消える(): void
    {
        $this->assertSame([$this->b->id => false, $this->c->id => false, $this->a->id => false], $this->hiddenFlags());

        $this->hide($this->c);

        // 画面が「非表示のリスト」に分けるので、並びは変えずに返す
        $this->assertSame([$this->b->id => false, $this->c->id => true, $this->a->id => false], $this->hiddenFlags());

        $this->show($this->c);

        $this->assertSame([$this->b->id => false, $this->c->id => false, $this->a->id => false], $this->hiddenFlags());
        $this->assertSame(0, PackingListHide::count());
    }

    public function test_非表示にしてもピン留めは残り、戻すとピン留めの側に出る(): void
    {
        $this->actingAsUser($this->user)->putJson("/api/lists/{$this->a->id}/pin")->assertNoContent();
        $this->hide($this->a);

        $response = $this->actingAsUser($this->user)->getJson('/api/lists')->assertOk();
        $this->assertSame($this->a->id, $response->json('data.0.id'));
        $this->assertTrue($response->json('data.0.is_pinned'));
        $this->assertTrue($response->json('data.0.is_hidden'));

        $this->show($this->a);

        $response = $this->actingAsUser($this->user)->getJson('/api/lists')->assertOk();
        $this->assertSame([$this->a->id, $this->b->id, $this->c->id], array_column($response->json('data'), 'id'));
        $this->assertTrue($response->json('data.0.is_pinned'));
        $this->assertFalse($response->json('data.0.is_hidden'));
    }

    public function test_手動で並べ替えでは、非表示の間も位置を保ち、戻すと同じ位置に出る(): void
    {
        $this->actingAsUser($this->user)->putJson('/api/me/list-sort', ['list_sort' => 'custom'])->assertNoContent();
        $this->actingAsUser($this->user)
            ->putJson('/api/me/list-order', ['list_ids' => [$this->a->id, $this->b->id, $this->c->id]])
            ->assertNoContent();
        $this->hide($this->b);

        // 表示中の a と c を入れ替える。画面は非表示の b も元の位置のまま送る（D-238）
        $this->actingAsUser($this->user)
            ->putJson('/api/me/list-order', ['list_ids' => [$this->c->id, $this->b->id, $this->a->id]])
            ->assertNoContent();
        $this->show($this->b);

        $this->assertSame([$this->c->id => false, $this->b->id => false, $this->a->id => false], $this->hiddenFlags());
    }

    public function test_送り直しても1行のままで、非表示にしていないリストを戻しても成功する(): void
    {
        $this->hide($this->a);
        $this->hide($this->a);
        $this->assertSame(1, PackingListHide::where('packing_list_id', $this->a->id)->count());

        $this->show($this->b);
        $this->show($this->a);
        $this->show($this->a);
        $this->assertSame(0, PackingListHide::count());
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

        $this->hide($this->a);
        $this->show($this->a);

        $this->assertEquals($before, $this->a->fresh()->updated_at);
        $this->assertSame([], $notified);
    }

    public function test_共同編集のリストの非表示は人ごとで、ほかのメンバーの一覧と閲覧・編集は変えない(): void
    {
        $member = User::factory()->create();
        $this->addMember($member, $this->a);

        // メンバーも参加しているリストを非表示にできる。非表示でも開いて項目を足せる
        $this->hide($this->a, $member);

        $this->assertTrue($this->hiddenFlags($member)[$this->a->id]);
        $this->actingAsUser($member)->getJson("/api/lists/{$this->a->id}")->assertOk();
        $this->actingAsUser($member)->postJson("/api/lists/{$this->a->id}/items", ['name' => '傘'])->assertCreated();
        // 所有者の一覧は今までどおり
        $this->assertFalse($this->hiddenFlags()[$this->a->id]);

        // 所有者が非表示にしても、メンバーの非表示とは別
        $this->hide($this->a);
        $this->show($this->a, $member);
        $this->assertTrue($this->hiddenFlags()[$this->a->id]);
        $this->assertFalse($this->hiddenFlags($member)[$this->a->id]);
    }

    public function test_共同編集から抜けた・外されたリストの非表示は消え、もう一度参加すると表示から始まる(): void
    {
        $owner = User::factory()->create();
        $shared = PackingList::factory()->for($owner)->create(['updated_at' => now()->subWeek()]);
        $this->addMember($this->user, $shared);
        $this->hide($shared);
        $this->hide($shared, $owner);

        // API-60：自分で抜ける。D-260：元に戻せる間は残し、次の日の0時の整理で消す。所有者の非表示は残る
        $this->actingAsUser($this->user)->deleteJson("/api/lists/{$shared->id}/membership")->assertNoContent();
        $this->assertArrayNotHasKey($shared->id, $this->hiddenFlags());
        $this->assertTrue(PackingListHide::where('user_id', $this->user->id)->exists());
        $this->purgeTrash();
        $this->assertFalse(PackingListHide::where('user_id', $this->user->id)->exists());
        $this->assertTrue(PackingListHide::where('user_id', $owner->id)->exists());

        // もう一度参加すると表示で始まる。非表示にして、API-59 で外される
        $member = $this->addMember($this->user, $shared);
        $this->assertFalse($this->hiddenFlags()[$shared->id]);
        $this->hide($shared);
        $this->actingAsUser($owner)->deleteJson("/api/lists/{$shared->id}/members/{$member->id}")->assertNoContent();

        $this->assertFalse(PackingListHide::where('user_id', $this->user->id)->exists());
        $this->assertArrayNotHasKey($shared->id, $this->hiddenFlags());
    }

    public function test_リストを削除する・退会すると非表示も消える(): void
    {
        $this->hide($this->b);
        $this->actingAsUser($this->user)->deleteJson("/api/lists/{$this->b->id}")->assertNoContent();
        // D-260：元に戻せる間は残し、次の日の0時の整理でリストと一緒に消える
        $this->assertSame(1, PackingListHide::count());
        $this->purgeTrash();
        $this->assertSame(0, PackingListHide::count());

        $member = User::factory()->create();
        $this->addMember($member, $this->a);
        $this->hide($this->a, $member);
        $member->delete();
        $this->assertSame(0, PackingListHide::count());
    }

    public function test_非表示のリストもまとめ表示に残り、新しく選べる(): void
    {
        $this->actingAsUser($this->user)
            ->postJson('/api/combined-views', ['name' => '旅行', 'list_ids' => [$this->a->id, $this->b->id]])
            ->assertCreated();
        $this->hide($this->a);
        $this->hide($this->c);

        $this->actingAsUser($this->user)->getJson('/api/combined-views')->assertOk()
            ->assertJsonPath('data.0.lists.0.id', $this->a->id);
        // D-238（利用者が選んだ）：リストを選ぶ所でも今までどおり選べる
        $this->actingAsUser($this->user)
            ->postJson('/api/combined-views', ['name' => '冬', 'list_ids' => [$this->c->id, $this->b->id]])
            ->assertCreated();
    }

    public function test_非表示にしても一般公開・限定公開は今までどおり見られる(): void
    {
        $this->a->forceFill(['share_token' => str_repeat('h', 32)])->save();
        PackingListItem::factory()->for($this->a)->create(['name' => 'タオル']);
        $this->actingAsUser($this->user)->postJson("/api/lists/{$this->a->id}/public-content")->assertCreated();
        $this->hide($this->a);

        $this->app['auth']->forgetGuards();
        $this->getJson('/api/shared/lists/'.str_repeat('h', 32))->assertOk()
            ->assertJsonPath('data.title', $this->a->title);
        $this->getJson("/api/public/lists/{$this->publicId($this->a)}")->assertOk()
            ->assertJsonPath('data.title', $this->a->title);
        // 自分の一覧でも、公開中・限定公開の印は今までどおり
        $card = collect($this->actingAsUser($this->user)->getJson('/api/lists')->assertOk()->json('data'))
            ->firstWhere('id', $this->a->id);
        $this->assertTrue($card['is_hidden']);
        $this->assertTrue($card['is_public']);
        $this->assertTrue($card['has_share_link']);
    }

    public function test_非表示のリストも100件の上限に数え、複製したリストは表示で始まる(): void
    {
        $this->hide($this->a);

        $response = $this->actingAsUser($this->user)
            ->postJson("/api/lists/{$this->a->id}/duplicate", ['title' => '複製'])
            ->assertCreated();
        $this->assertFalse($this->hiddenFlags()[$response->json('data.id')]);

        PackingList::factory()->count(96)->for($this->user)->create();
        PackingListHide::insertOrIgnore($this->user->packingLists()->pluck('id')->map(fn (int $id) => [
            'user_id' => $this->user->id,
            'packing_list_id' => $id,
            'created_at' => now(),
            'updated_at' => now(),
        ])->all());
        $this->actingAsUser($this->user)
            ->postJson('/api/lists', ['title' => '旅行', 'category_id' => Category::firstOrFail()->id])
            ->assertUnprocessable()
            ->assertJsonPath('code', 'list_limit_reached');
    }

    public function test_見られないリストは404で、何も残さない(): void
    {
        $others = PackingList::factory()->create();

        foreach (['putJson', 'deleteJson'] as $method) {
            $this->actingAsUser($this->user)->{$method}("/api/lists/{$others->id}/hidden")
                ->assertNotFound()->assertJsonPath('code', 'not_found');
            $this->actingAsUser($this->user)->{$method}('/api/lists/999999/hidden')
                ->assertNotFound()->assertJsonPath('code', 'not_found');
        }

        $this->assertSame(0, PackingListHide::count());
    }

    public function test_本文の項目は受け取らない(): void
    {
        $this->actingAsUser($this->user)
            ->putJson("/api/lists/{$this->a->id}/hidden", ['user_id' => 1])
            ->assertUnprocessable()
            ->assertJsonPath('code', 'validation_error')
            ->assertJsonPath('errors.user_id.0', 'この項目は送信できません。');
        $this->assertSame(0, PackingListHide::count());

        $this->hide($this->a);
        $this->actingAsUser($this->user)
            ->deleteJson("/api/lists/{$this->a->id}/hidden", ['is_hidden' => false])
            ->assertUnprocessable()
            ->assertJsonPath('errors.is_hidden.0', 'この項目は送信できません。');
        $this->assertSame(1, PackingListHide::count());
    }

    public function test_ログインしていなければ401、メール未認証なら403(): void
    {
        $this->putJson("/api/lists/{$this->a->id}/hidden")->assertUnauthorized();
        $this->deleteJson("/api/lists/{$this->a->id}/hidden")->assertUnauthorized();

        $unverified = User::factory()->unverified()->create();
        $list = PackingList::factory()->for($unverified)->create();
        $this->actingAsUser($unverified)->putJson("/api/lists/{$list->id}/hidden")
            ->assertForbidden()->assertJsonPath('code', 'email_not_verified');
        $this->actingAsUser($unverified)->deleteJson("/api/lists/{$list->id}/hidden")
            ->assertForbidden()->assertJsonPath('code', 'email_not_verified');
        $this->assertSame(0, PackingListHide::count());
    }
}
