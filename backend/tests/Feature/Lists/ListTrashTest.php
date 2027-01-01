<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListHide;
use App\Models\PackingListItem;
use App\Models\PackingListMember;
use App\Models\PackingListPin;
use App\Models\User;
use App\Services\ListChangeNotifier;

/**
 * リストの削除・抜けるを元に戻す（F-04・F-34、API-09・60・92・93、D-260）。
 * 削除したリスト・抜けたメンバーは、次の日の0時の整理（maintenance:cleanup）まで残して誰にも見せない。
 */
class ListTrashTest extends ListApiTestCase
{
    private const NOT_FOUND = ['message' => 'ページが見つかりません。', 'code' => 'not_found'];

    private User $owner;

    private User $member;

    private User $stranger;

    private PackingList $list;

    protected function setUp(): void
    {
        parent::setUp();

        $this->owner = User::factory()->create(['display_name' => 'おかあさん']);
        $this->member = User::factory()->create(['display_name' => 'たろう']);
        $this->stranger = User::factory()->create(['display_name' => 'しらない人']);
        $this->list = PackingList::factory()->for($this->owner)->create([
            'title' => '週末の買い物',
            'grouping_revision' => 4,
            'updated_at' => now()->subDay()->startOfSecond(),
        ]);
    }

    /**
     * 1つのテストの中で所有者・メンバーを入れ替えて送るので、前の人のログインを残さない。
     */
    protected function actingAsUser(User $user): static
    {
        $this->app['auth']->forgetGuards();

        return parent::actingAsUser($user);
    }

    private function addMember(User $user, ?PackingList $list = null): PackingListMember
    {
        return ($list ?? $this->list)->members()->create(['user_id' => $user->id]);
    }

    /**
     * @return array<int, array<string, mixed>> 自分のリスト一覧（API-05）の行。リストIDで引く
     */
    private function index(User $user): array
    {
        return array_column($this->actingAsUser($user)->getJson('/api/lists')->assertOk()->json('data'), null, 'id');
    }

    /**
     * メンバーが足したグループ。抜けた・外された後も、リストに残す（D-282）。
     */
    private function addedGroup(string $name): PackingListGroup
    {
        return PackingListGroup::factory()->for($this->list)->create(['name' => $name, 'sort_order' => 5]);
    }

    // ---- API-92 削除したリストを戻す ----

    public function test_削除したリストを戻すと、中身・メンバー・本人ごとの設定ごと、更新日時を変えずに元の位置へ戻る(): void
    {
        $this->addMember($this->member);
        $newer = PackingList::factory()->for($this->owner)->create(['updated_at' => now()]);
        $older = PackingList::factory()->for($this->owner)->create(['updated_at' => now()->subWeek()]);
        $item = PackingListItem::factory()->for($this->list)->create(['name' => '牛乳', 'is_checked' => true]);
        $this->actingAsUser($this->owner)->putJson("/api/lists/{$this->list->id}/pin")->assertNoContent();
        $this->actingAsUser($this->member)->putJson("/api/lists/{$this->list->id}/hidden")->assertNoContent();
        $view = $this->actingAsUser($this->owner)
            ->postJson('/api/combined-views', ['name' => 'まとめ', 'list_ids' => [$this->list->id, $newer->id]])
            ->assertCreated()->json('data.id');
        $updatedAt = $this->list->fresh()->updated_at->toJSON();

        $this->actingAsUser($this->owner)->deleteJson("/api/lists/{$this->list->id}")->assertNoContent();
        $this->assertArrayNotHasKey($this->list->id, $this->index($this->owner));
        $this->assertArrayNotHasKey($this->list->id, $this->index($this->member));
        $this->actingAsUser($this->owner)->getJson("/api/combined-views/{$view}")->assertJsonCount(1, 'data.lists');

        $this->travel(1)->minutes();
        $this->actingAsUser($this->owner)->postJson("/api/lists/{$this->list->id}/restore")->assertNoContent();
        // 応答が届かずに送り直しても同じ
        $this->actingAsUser($this->owner)->postJson("/api/lists/{$this->list->id}/restore")->assertNoContent();

        $restored = $this->list->fresh();
        $this->assertFalse($restored->trashed());
        $this->assertSame($updatedAt, $restored->updated_at->toJSON());
        $this->assertSame(4, $restored->grouping_revision);
        // ピン留めは本人ごと（D-218）。ほかのリストは更新日の新しい順
        $this->assertSame([$this->list->id, $newer->id, $older->id], array_keys($this->index($this->owner)));
        $this->assertTrue($this->index($this->member)[$this->list->id]['is_hidden']);
        $this->assertSame(1, $this->index($this->owner)[$this->list->id]['member_count']);
        $this->assertTrue($item->fresh()->is_checked);
        $this->actingAsUser($this->member)->getJson("/api/lists/{$this->list->id}")->assertOk();
        $this->actingAsUser($this->owner)->getJson("/api/combined-views/{$view}")->assertJsonCount(2, 'data.lists');
    }

    public function test_削除したリストは、戻すまで中の項目・グループ・リンクも使えない(): void
    {
        $this->addMember($this->member);
        $group = PackingListGroup::factory()->for($this->list)->create(['name' => '冷蔵']);
        $item = PackingListItem::factory()->for($this->list)->create(['name' => '牛乳', 'group_id' => $group->id]);
        $trashedItem = PackingListItem::factory()->for($this->list)->create(['name' => 'パン', 'deleted_at' => now()]);
        $token = $this->actingAsUser($this->owner)->postJson("/api/lists/{$this->list->id}/invite-link")
            ->assertOk()->json('data.invite_token');
        $other = PackingList::factory()->for($this->member)->create();

        $this->actingAsUser($this->owner)->deleteJson("/api/lists/{$this->list->id}")->assertNoContent();

        foreach ([$this->owner, $this->member] as $user) {
            $this->actingAsUser($user)->patchJson("/api/items/{$item->id}", ['is_checked' => true])
                ->assertNotFound()->assertExactJson(self::NOT_FOUND);
            $this->actingAsUser($user)->patchJson("/api/groups/{$group->id}", ['name' => '冷凍'])
                ->assertNotFound()->assertExactJson(self::NOT_FOUND);
            $this->actingAsUser($user)->postJson("/api/items/{$trashedItem->id}/restore")
                ->assertNotFound()->assertExactJson(self::NOT_FOUND);
        }
        $this->actingAsUser($this->stranger)->getJson("/api/invites/{$token}")->assertNotFound();
        $this->actingAsUser($this->stranger)->postJson("/api/invites/{$token}/join")->assertNotFound();
        // メンバーの行が残っていても、まとめ表示には入れられない
        $this->actingAsUser($this->member)
            ->postJson('/api/combined-views', ['name' => 'まとめ', 'list_ids' => [$this->list->id, $other->id]])
            ->assertUnprocessable()->assertJsonValidationErrors('list_ids');
        $this->assertFalse($item->fresh()->is_checked);
        $this->assertSame('冷蔵', $group->fresh()->name);
        $this->assertTrue($trashedItem->fresh()->trashed());

        // 戻すと、招待リンクも使える
        $this->actingAsUser($this->owner)->postJson("/api/lists/{$this->list->id}/restore")->assertNoContent();
        $this->actingAsUser($this->stranger)->postJson("/api/invites/{$token}/join")->assertOk();
        $this->actingAsUser($this->member)->patchJson("/api/items/{$item->id}", ['is_checked' => true])->assertOk();
    }

    public function test_削除した後に100件まで作っていたら戻せず、削除したままにする(): void
    {
        $this->actingAsUser($this->owner)->deleteJson("/api/lists/{$this->list->id}")->assertNoContent();
        // D-50：削除したリストは数えないので、削除した後に100件目を作れる
        PackingList::factory()->count(PackingList::MAX_PER_USER - 1)->for($this->owner)->create();
        $this->actingAsUser($this->owner)->postJson('/api/lists', ['title' => '100件目', 'category_id' => $this->categoryId('旅行・お泊まり')])
            ->assertCreated();

        $this->actingAsUser($this->owner)->postJson("/api/lists/{$this->list->id}/restore")
            ->assertUnprocessable()
            ->assertExactJson(['message' => 'リストは100件までです。', 'code' => 'list_limit_reached']);
        $this->assertSoftDeleted($this->list);
    }

    public function test_所有者でなければ・整理で消えた後は404で、戻さない(): void
    {
        $this->addMember($this->member);
        $this->actingAsUser($this->owner)->deleteJson("/api/lists/{$this->list->id}")->assertNoContent();

        // D-43・D-119：メンバー・他人には、存在しないリストと同じ404
        foreach ([$this->member, $this->stranger] as $user) {
            $this->actingAsUser($user)->postJson("/api/lists/{$this->list->id}/restore")
                ->assertNotFound()->assertExactJson(self::NOT_FOUND);
        }
        $this->assertSoftDeleted($this->list);
        // 削除していないリストを、所有者でない人が送っても同じ
        $others = PackingList::factory()->for($this->stranger)->create();
        $this->actingAsUser($this->owner)->postJson("/api/lists/{$others->id}/restore")
            ->assertNotFound()->assertExactJson(self::NOT_FOUND);

        $this->purgeTrash();
        $this->actingAsUser($this->owner)->postJson("/api/lists/{$this->list->id}/restore")
            ->assertNotFound()->assertExactJson(self::NOT_FOUND);
        $this->actingAsUser($this->owner)->postJson('/api/lists/999999/restore')
            ->assertNotFound()->assertExactJson(self::NOT_FOUND);
    }

    public function test_戻すとメンバーへ配信する(): void
    {
        $this->addMember($this->member);
        $this->actingAsUser($this->owner)->deleteJson("/api/lists/{$this->list->id}")->assertNoContent();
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

        $this->actingAsUser($this->owner)->postJson("/api/lists/{$this->list->id}/restore")->assertNoContent();

        $this->assertSame([$this->list->id], $notified);
    }

    public function test_削除した公開リストの公開内容は、整理の前後で出したままにする(): void
    {
        $this->publish($this->list);
        $publicId = $this->publicId($this->list);

        $this->actingAsUser($this->owner)->deleteJson("/api/lists/{$this->list->id}")->assertNoContent();
        // D-196：公開内容は写しなので、元のリストの削除で消えない
        $this->getJson("/api/public/lists/{$publicId}")->assertOk();
        $this->actingAsUser($this->owner)->getJson('/api/me/public-lists')->assertJsonPath('data.0.id', $publicId);

        $this->purgeTrash();
        $this->getJson("/api/public/lists/{$publicId}")->assertOk();
        $this->assertDatabaseHas('public_lists', ['id' => $publicId, 'packing_list_id' => null]);
    }

    // ---- API-93 抜けたリストに戻る ----

    public function test_抜けたリストに戻ると、本人ごとの設定・参加した順もそのまま戻る(): void
    {
        $first = $this->addMember($this->stranger);
        $first->forceFill(['created_at' => now()->subDays(3)])->save();
        $row = $this->addMember($this->member);
        $row->forceFill(['created_at' => now()->subDays(2)])->save();
        $later = User::factory()->create(['display_name' => 'あとから']);
        $this->addMember($later);
        $added = $this->addedGroup('パパの物');
        PackingListItem::factory()->for($this->list)->create(['name' => '目薬', 'group_id' => $added->id]);
        $own = PackingList::factory()->for($this->member)->create(['updated_at' => now()]);
        $this->actingAsUser($this->member)->putJson("/api/lists/{$this->list->id}/pin")->assertNoContent();
        $this->actingAsUser($this->member)->putJson("/api/lists/{$this->list->id}/hidden")->assertNoContent();
        $view = $this->actingAsUser($this->member)
            ->postJson('/api/combined-views', ['name' => 'まとめ', 'list_ids' => [$this->list->id, $own->id]])
            ->assertCreated()->json('data.id');

        $this->actingAsUser($this->member)->deleteJson("/api/lists/{$this->list->id}/membership")->assertNoContent();

        // 抜けている間はメンバーでない。ほかの人には見せず、数えない
        $this->assertArrayNotHasKey($this->list->id, $this->index($this->member));
        $this->actingAsUser($this->member)->getJson("/api/lists/{$this->list->id}")->assertNotFound();
        $this->actingAsUser($this->member)->getJson("/api/combined-views/{$view}")->assertJsonCount(1, 'data.lists');
        $this->assertSame(2, $this->index($this->owner)[$this->list->id]['member_count']);
        $this->assertSame(['しらない人', 'あとから'], array_column(
            $this->actingAsUser($this->owner)->getJson("/api/lists/{$this->list->id}/members")->json('data.members'),
            'display_name',
        ));
        // 2回抜けることはできない
        $this->actingAsUser($this->member)->deleteJson("/api/lists/{$this->list->id}/membership")->assertNotFound();

        $this->actingAsUser($this->member)->postJson("/api/lists/{$this->list->id}/membership/restore")->assertNoContent();
        $this->actingAsUser($this->member)->postJson("/api/lists/{$this->list->id}/membership/restore")->assertNoContent();

        $entry = $this->index($this->member)[$this->list->id];
        $this->assertTrue($entry['is_pinned']);
        $this->assertTrue($entry['is_hidden']);
        $this->actingAsUser($this->member)->getJson("/api/combined-views/{$view}")->assertJsonCount(2, 'data.lists');
        $this->assertModelExists($added);
        $this->assertSame(['しらない人', 'たろう', 'あとから'], array_column(
            $this->actingAsUser($this->owner)->getJson("/api/lists/{$this->list->id}/members")->json('data.members'),
            'display_name',
        ));
        $this->assertSame(1, PackingListMember::where('user_id', $this->member->id)->count());
    }

    public function test_抜けていない人・所有者・他人と、リストが削除された後・整理の後は404(): void
    {
        $this->addMember($this->member);
        $this->addMember($this->stranger);

        foreach ([$this->owner, $this->stranger, User::factory()->create()] as $user) {
            $this->actingAsUser($user)->postJson("/api/lists/{$this->list->id}/membership/restore")
                ->assertStatus($user->is($this->stranger) ? 204 : 404);
        }

        // 抜けた後に所有者がリストを削除した
        $this->actingAsUser($this->member)->deleteJson("/api/lists/{$this->list->id}/membership")->assertNoContent();
        $this->actingAsUser($this->owner)->deleteJson("/api/lists/{$this->list->id}")->assertNoContent();
        $this->actingAsUser($this->member)->postJson("/api/lists/{$this->list->id}/membership/restore")
            ->assertNotFound()->assertExactJson(self::NOT_FOUND);
        // 所有者が戻しても、抜けた人はメンバーに戻らない
        $this->actingAsUser($this->owner)->postJson("/api/lists/{$this->list->id}/restore")->assertNoContent();
        $this->assertSame([$this->stranger->id], $this->list->members()->pluck('user_id')->all());

        $this->purgeTrash();
        $this->actingAsUser($this->member)->postJson("/api/lists/{$this->list->id}/membership/restore")
            ->assertNotFound()->assertExactJson(self::NOT_FOUND);
        $this->assertSame(0, PackingListMember::withTrashed()->where('user_id', $this->member->id)->count());
    }

    public function test_抜けている間に人数がいっぱいになった・参加できる数を超える・リンクで共有したときは戻れない(): void
    {
        $this->addMember($this->member);
        $this->actingAsUser($this->member)->deleteJson("/api/lists/{$this->list->id}/membership")->assertNoContent();

        // 所有者を入れて10人まで。抜けている間に空いた枠へ、ほかの人が参加した
        $others = User::factory()->count(PackingList::MAX_PEOPLE - 1)->create();
        foreach ($others as $other) {
            $this->addMember($other);
        }
        $this->actingAsUser($this->member)->postJson("/api/lists/{$this->list->id}/membership/restore")
            ->assertUnprocessable()
            ->assertExactJson(['message' => 'このリストのメンバーは10人までです。', 'code' => 'member_limit_reached']);
        $this->list->members()->where('user_id', $others->first()->id)->forceDelete();

        // 参加できるリストは100件まで（自分のリストとは別に数える）
        foreach (PackingList::factory()->count(User::MAX_JOINED_LISTS)->create() as $joined) {
            $this->addMember($this->member, $joined);
        }
        $this->actingAsUser($this->member)->postJson("/api/lists/{$this->list->id}/membership/restore")
            ->assertUnprocessable()
            ->assertExactJson(['message' => '参加できるリストは100件までです。', 'code' => 'joined_list_limit_reached']);
        // forceDelete は一時削除の条件を付けずに消すので、抜けた行を残すよう条件を書く
        PackingListMember::where('user_id', $this->member->id)->whereNull('deleted_at')->forceDelete();

        // D-119：リンクで共有中のリストは共同編集にできない。最後の人が抜けた後なら、所有者はリンクを作れる
        $this->list->members()->whereNull('deleted_at')->forceDelete();
        $this->actingAsUser($this->owner)->postJson("/api/lists/{$this->list->id}/share-link")->assertSuccessful();
        $this->actingAsUser($this->member)->postJson("/api/lists/{$this->list->id}/membership/restore")
            ->assertUnprocessable()
            ->assertExactJson(['message' => 'リンクで共有中のリストには戻れません。', 'code' => 'list_not_private']);

        $this->assertTrue(PackingListMember::onlyTrashed()->where('user_id', $this->member->id)->exists());
        $this->assertArrayNotHasKey($this->list->id, $this->index($this->member));
    }

    public function test_抜けた後に招待リンクから参加し直すと、前の設定は持ち越さずに新しく参加する(): void
    {
        $row = $this->addMember($this->member);
        $row->forceFill(['created_at' => now()->subWeek()])->save();
        $added = $this->addedGroup('パパの物');
        $this->actingAsUser($this->member)->putJson("/api/lists/{$this->list->id}/pin")->assertNoContent();
        $this->actingAsUser($this->member)->putJson("/api/lists/{$this->list->id}/hidden")->assertNoContent();
        $token = $this->actingAsUser($this->owner)->postJson("/api/lists/{$this->list->id}/invite-link")
            ->assertOk()->json('data.invite_token');
        $this->actingAsUser($this->member)->deleteJson("/api/lists/{$this->list->id}/membership")->assertNoContent();

        $this->actingAsUser($this->member)->postJson("/api/invites/{$token}/join")->assertOk();

        $entry = $this->index($this->member)[$this->list->id];
        $this->assertFalse($entry['is_pinned']);
        $this->assertFalse($entry['is_hidden']);
        // D-282：メンバーが足したグループ・項目は、いなくなった後もリストに残す
        $this->assertModelExists($added);
        $this->assertSame(0, PackingListPin::where('user_id', $this->member->id)->count());
        $this->assertSame(0, PackingListHide::where('user_id', $this->member->id)->count());
        $joined = PackingListMember::withTrashed()->where('user_id', $this->member->id)->sole();
        $this->assertFalse($joined->trashed());
        $this->assertTrue($joined->created_at->isToday());
        // 参加し直した後は、抜ける前に戻ることはない（すでにメンバーなので成功だけ返す）
        $this->actingAsUser($this->member)->postJson("/api/lists/{$this->list->id}/membership/restore")->assertNoContent();
        $this->assertSame(1, PackingListMember::withTrashed()->where('user_id', $this->member->id)->count());
    }

    public function test_所有者が外したメンバーは、すぐ片付けて戻せない(): void
    {
        $row = $this->addMember($this->member);
        $added = $this->addedGroup('パパの物');

        $this->actingAsUser($this->owner)->deleteJson("/api/lists/{$this->list->id}/members/{$row->id}")->assertNoContent();

        $this->assertModelMissing($row);
        // D-282：メンバーが足したグループ・項目は、いなくなった後もリストに残す
        $this->assertModelExists($added);
        $this->actingAsUser($this->member)->postJson("/api/lists/{$this->list->id}/membership/restore")
            ->assertNotFound()->assertExactJson(self::NOT_FOUND);
    }

    public function test_最後のメンバーが戻ったときも配信する(): void
    {
        $this->addMember($this->member);
        $this->actingAsUser($this->member)->deleteJson("/api/lists/{$this->list->id}/membership")->assertNoContent();
        $notified = [];
        $this->app->instance(ListChangeNotifier::class, new class($notified) extends ListChangeNotifier
        {
            /**
             * @param  list<array{int, string|null}>  $notified
             */
            public function __construct(private array &$notified) {}

            public function notify(int $listId, ?string $socketId = null): void
            {
                $this->notified[] = [$listId, $socketId];
            }
        });

        $this->actingAsUser($this->member)->withHeader('X-Socket-ID', '1234.5678')
            ->postJson("/api/lists/{$this->list->id}/membership/restore")->assertNoContent();

        $this->assertSame([[$this->list->id, '1234.5678']], $notified);
    }

    // ---- 毎日の整理 ----

    public function test_整理は10分以上前に削除したリスト・抜けたメンバーだけを消し、抜けた人の設定も片付ける(): void
    {
        $this->freezeSecond();
        $row = $this->addMember($this->member);
        $added = $this->addedGroup('パパの物');
        $addedItem = PackingListItem::factory()->for($this->list)->create(['name' => '目薬', 'group_id' => $added->id, 'edited_by' => $this->member->id]);
        $own = PackingList::factory()->for($this->member)->create();
        $view = $this->member->combinedViews()->create(['name' => 'まとめ']);
        $view->lists()->sync([$this->list->id => ['sort_order' => 0], $own->id => ['sort_order' => 1]]);
        PackingListPin::create(['user_id' => $this->member->id, 'packing_list_id' => $this->list->id]);
        PackingListHide::create(['user_id' => $this->member->id, 'packing_list_id' => $this->list->id]);
        $row->forceFill(['deleted_at' => now()->subMinutes(PackingList::TRASH_GRACE_MINUTES)])->save();

        $old = PackingList::factory()->for($this->owner)->create(['deleted_at' => now()->subMinutes(PackingList::TRASH_GRACE_MINUTES)]);
        $oldItem = PackingListItem::factory()->for($old)->create();
        $recent = PackingList::factory()->for($this->owner)->create(['deleted_at' => now()->subMinutes(PackingList::TRASH_GRACE_MINUTES)->addSecond()]);
        $recentMember = $this->addMember($this->stranger, $own);
        $recentMember->forceFill(['deleted_at' => now()->subMinutes(PackingList::TRASH_GRACE_MINUTES)->addSecond()])->save();

        $this->artisan('maintenance:cleanup')
            ->expectsOutput('未認証アカウント0件、削除したリスト1件、抜けたメンバー1件、削除済みの持ち物0件、期限切れのログイン情報0件、使われなくなったタグ0件、写真の読み取りの記録0件を削除しました。')
            ->assertSuccessful();

        $this->assertModelMissing($old);
        $this->assertModelMissing($oldItem);
        $this->assertSoftDeleted($recent);
        $this->assertModelMissing($row);
        // D-282：メンバーが足したグループ・項目は、いなくなった後もリストに残す
        $this->assertModelExists($added);
        $this->assertModelExists($addedItem);
        $this->assertSame([$own->id], $view->lists()->pluck('packing_lists.id')->all());
        $this->assertSame(0, PackingListPin::count());
        $this->assertSame(0, PackingListHide::count());
        $this->assertSoftDeleted($recentMember);
        // ほかの人のリスト・共有の内容と版・更新日時は変えない
        $this->assertNotSoftDeleted($this->list);
        $this->assertSame(4, $this->list->fresh()->grouping_revision);
        $this->assertTrue($this->list->fresh()->updated_at->equalTo($this->list->updated_at));
    }
}
