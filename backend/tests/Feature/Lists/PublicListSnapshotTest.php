<?php

namespace Tests\Feature\Lists;

use App\Enums\GroupCheckMode;
use App\Enums\ReportReason;
use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use App\Models\PublicList;
use App\Models\PublicListItem;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Testing\TestResponse;

/**
 * D-136：公開は、公開した時点の内容を写した雛形にする（F-08〜F-11・F-17・F-33、API-14〜17・26・53・73）。
 */
class PublicListSnapshotTest extends ListApiTestCase
{
    private User $owner;

    private PackingList $list;

    private PackingListGroup $group;

    private PackingListItem $towel;

    protected function setUp(): void
    {
        parent::setUp();

        $this->travelTo(Carbon::parse('2026-11-29 10:00:00'));
        $this->owner = User::factory()->create(['password' => 'Password1!']);
        $this->list = PackingList::factory()->for($this->owner)->create([
            'title' => '夏の旅行', 'description' => '2泊3日', 'category_id' => $this->categoryId('旅行・お泊まり'),
            'grouping_revision' => 4, 'updated_at' => now()->subDay(),
        ]);
        $this->group = PackingListGroup::factory()->for($this->list)->create(['name' => '洗面', 'sort_order' => 0, 'check_mode' => 'repeat']);
        $this->towel = PackingListItem::factory()->for($this->list)->create(['name' => 'タオル', 'sort_order' => 1, 'group_id' => $this->group->id]);
        PackingListItem::factory()->for($this->list)->create(['name' => '着替え', 'sort_order' => 2]);
    }

    /**
     * API-14 で公開する（本人の操作）。
     */
    private function publishByApi(bool $isPublic = true): TestResponse
    {
        return $this->actingAsUser($this->owner)->patchJson("/api/lists/{$this->list->id}/visibility", ['is_public' => $isPublic]);
    }

    /**
     * API-73 公開内容を更新する。
     *
     * @param  array<string, mixed>  $body
     */
    private function refresh(array $body = []): TestResponse
    {
        return $this->actingAsUser($this->owner)->putJson("/api/lists/{$this->list->id}/public-content", $body);
    }

    /**
     * @return list<string>
     */
    private function publicItemNames(): array
    {
        $this->app['auth']->forgetGuards();

        return array_column($this->withoutToken()->getJson("/api/public/lists/{$this->list->id}")->assertOk()->json('data.items'), 'name');
    }

    public function test_公開した後に元のリストを変えても、公開内容は変わらない(): void
    {
        $this->publishByApi()->assertOk();

        // 持ち物・グループ・並び順・名前・説明文・カテゴリー・チェックを変える
        $this->actingAsUser($this->owner)->patchJson("/api/items/{$this->towel->id}", ['name' => 'バスタオル', 'is_checked' => true])->assertOk();
        $this->postJson("/api/lists/{$this->list->id}/items", ['name' => '日焼け止め'])->assertCreated();
        $this->patchJson("/api/lists/{$this->list->id}", [
            'title' => '冬の旅行', 'description' => '変更', 'category_id' => $this->categoryId('買い物'),
        ])->assertOk();
        $this->group->update(['name' => '洗面用具']);

        $this->app['auth']->forgetGuards();
        $this->withoutToken()->getJson("/api/public/lists/{$this->list->id}")->assertOk()
            ->assertJsonPath('data.title', '夏の旅行')
            ->assertJsonPath('data.description', '2泊3日')
            ->assertJsonPath('data.category.name', '旅行・お泊まり')
            ->assertJsonPath('data.groups.0.name', '洗面')
            ->assertJsonPath('data.groups.0.check_mode', 'repeat');
        $this->assertSame(['タオル', '着替え'], $this->publicItemNames());
        // 公開リスト一覧も、公開した時点の名前・カテゴリーで探す
        $this->getJson('/api/public/lists?keyword=夏')->assertJsonPath('data.0.id', $this->list->id);
        $this->getJson('/api/public/lists?keyword=冬')->assertJsonCount(0, 'data');
        $this->getJson('/api/public/lists?category_id='.$this->categoryId('買い物'))->assertJsonCount(0, 'data');
    }

    public function test_チェック状態・前回チェックした日・チェックした人・削除した持ち物は写さない(): void
    {
        $this->actingAsUser($this->owner)->patchJson("/api/items/{$this->towel->id}", ['is_checked' => true])->assertOk();
        PackingListItem::factory()->for($this->list)->create(['name' => '削除済み', 'deleted_at' => now()]);
        $this->group->update(['is_checked' => true]);

        $this->publishByApi()->assertOk();

        $this->assertSame(['id', 'packing_list_id', 'group_id', 'name', 'memo', 'sort_order'], array_keys(PublicListItem::firstOrFail()->getAttributes()));
        $this->assertSame(['タオル', '着替え'], $this->publicItemNames());
        foreach ($this->getJson("/api/public/lists/{$this->list->id}")->json('data.items') as $item) {
            $this->assertSame(['id', 'name', 'memo', 'group_id', 'sort_order'], array_keys($item));
        }
        $this->assertArrayNotHasKey('is_checked', $this->getJson("/api/public/lists/{$this->list->id}")->json('data.groups.0'));
    }

    public function test_公開内容を更新すると今の内容に置き換え、最初に公開した日時と一覧の順番は変えない(): void
    {
        $this->publishByApi()->assertOk();
        $publishedAt = PublicList::findOrFail($this->list->id)->published_at;
        $oldId = PublicListItem::where('name', 'タオル')->value('id');
        $listUpdatedAt = $this->list->fresh()->updated_at;

        $this->travelTo(Carbon::parse('2026-12-01 09:00:00'));
        $this->actingAsUser($this->owner)->patchJson("/api/items/{$this->towel->id}", ['name' => 'バスタオル'])->assertOk();
        $this->patchJson("/api/lists/{$this->list->id}", ['title' => '冬の旅行'])->assertOk();
        $listUpdatedAt = $this->list->fresh()->updated_at;

        $this->travelTo(Carbon::parse('2026-12-02 09:00:00'));
        $this->refresh()->assertOk()->assertExactJson(['data' => [
            'is_public' => true, 'public_updated_at' => now()->toJSON(),
        ]]);

        $public = PublicList::findOrFail($this->list->id);
        $this->assertSame('冬の旅行', $public->title);
        $this->assertTrue($public->published_at->equalTo($publishedAt));
        $this->assertSame(['バスタオル', '着替え'], $this->publicItemNames());
        // D-24：公開内容はリストの内容そのものではないので、自分のリスト一覧の順番・revision は変えない
        $this->assertTrue($this->list->fresh()->updated_at->equalTo($listUpdatedAt));
        $this->assertSame(4, $this->list->fresh()->grouping_revision);
        // 更新前の写しの持ち物は残らない（開いたままの画面の番号では取り込めない、V-26）
        $this->assertNull(PublicListItem::find($oldId));
        $this->actingAsUser($this->owner)->getJson("/api/lists/{$this->list->id}")->assertJsonPath('data.public_updated_at', now()->toJSON());
    }

    public function test_公開内容の更新は公開と同じ条件で、公開していない・他人のリストは404(): void
    {
        // 公開していない
        $this->refresh()->assertNotFound()->assertJsonPath('code', 'not_found');

        $this->publishByApi()->assertOk();
        $before = PublicList::findOrFail($this->list->id)->content_updated_at;

        // 持ち物が0件
        $this->list->items()->delete();
        $this->refresh()->assertUnprocessable()->assertExactJson([
            'message' => '公開するには持ち物が1件以上必要です。', 'code' => 'list_has_no_items',
        ]);
        $this->assertSame(['タオル', '着替え'], $this->publicItemNames());

        // 本文の項目は受け付けない（C-03）
        $this->refresh(['title' => '改ざん'])->assertUnprocessable()->assertJsonPath('errors.title', ['この項目は送信できません。']);

        // 他人のリスト・存在しないリスト
        $this->app['auth']->forgetGuards();
        $stranger = User::factory()->create();
        $this->actingAsUser($stranger)->putJson("/api/lists/{$this->list->id}/public-content")->assertNotFound();
        $this->putJson('/api/lists/9999999/public-content')->assertNotFound();
        $this->assertTrue(PublicList::findOrFail($this->list->id)->content_updated_at->equalTo($before));

        // ログイン・メール認証
        $this->app['auth']->forgetGuards();
        $this->withoutToken()->putJson("/api/lists/{$this->list->id}/public-content")->assertUnauthorized();
        $this->app['auth']->forgetGuards();
        $this->actingAsUser(User::factory()->unverified()->create())->putJson("/api/lists/{$this->list->id}/public-content")
            ->assertForbidden()->assertJsonPath('code', 'email_not_verified');
    }

    public function test_一覧の新しい順は最初に公開した日時で、公開をやめてまた公開したらその日時になる(): void
    {
        $older = PackingList::factory()->create(['created_at' => now()->subYear()]);
        PackingListItem::factory()->for($older)->create();

        // 作成は古いが、後で公開したリストが上
        $this->publishByApi()->assertOk();
        $this->travelTo(now()->addHour());
        $this->app['auth']->forgetGuards();
        $this->actingAsUser($older->user)->patchJson("/api/lists/{$older->id}/visibility", ['is_public' => true])->assertOk();
        $this->assertSame([$older->id, $this->list->id], array_column($this->getJson('/api/public/lists')->json('data'), 'id'));

        // 公開内容を更新しても上には戻さない
        $this->travelTo(now()->addHour());
        $this->app['auth']->forgetGuards();
        $this->refresh()->assertOk();
        $this->assertSame([$older->id, $this->list->id], array_column($this->getJson('/api/public/lists')->json('data'), 'id'));

        // 公開をやめてもう一度公開したら、そのときが最初に公開した日時
        $this->publishByApi(false)->assertOk();
        $this->assertDatabaseMissing('public_lists', ['packing_list_id' => $this->list->id]);
        $this->travelTo(now()->addHour());
        $this->publishByApi()->assertOk();
        $this->assertSame([$this->list->id, $older->id], array_column($this->getJson('/api/public/lists')->json('data'), 'id'));
    }

    public function test_コピー・取り込みは公開内容から作り、コピー元は元のリストの番号を記録する(): void
    {
        $this->publishByApi()->assertOk();
        $this->actingAsUser($this->owner)->patchJson("/api/items/{$this->towel->id}", ['name' => 'バスタオル'])->assertOk();

        $copier = User::factory()->create();
        $this->app['auth']->forgetGuards();
        $copyId = $this->actingAsUser($copier)->postJson("/api/public/lists/{$this->list->id}/copy")->assertCreated()->json('data.id');
        $copy = PackingList::findOrFail($copyId);
        $this->assertSame('夏の旅行', $copy->title);
        $this->assertSame(['タオル', '着替え'], $copy->items()->orderBy('sort_order')->pluck('name')->all());
        $this->assertSame([false, false], $copy->items()->pluck('is_checked')->all());
        $this->assertSame(GroupCheckMode::Repeat, $copy->groups()->sole()->check_mode);
        $this->assertSame($this->list->id, $copy->source_list_id);
        $this->getJson('/api/public/lists?sort=most_copied')->assertJsonPath('data.0.id', $this->list->id);

        // コピーした後に公開内容を更新しても、コピーは変わらない
        $this->app['auth']->forgetGuards();
        $this->refresh()->assertOk();
        $this->assertSame(['タオル', '着替え'], $copy->items()->orderBy('sort_order')->pluck('name')->all());

        // 取り込みも公開内容（写しの番号）から
        $target = PackingList::factory()->for($copier)->create();
        $id = PublicListItem::where('packing_list_id', $this->list->id)->where('name', 'バスタオル')->value('id');
        $this->app['auth']->forgetGuards();
        $this->actingAsUser($copier)->postJson("/api/public/lists/{$this->list->id}/items/import", [
            'item_ids' => [$id], 'destination_list_id' => $target->id,
        ])->assertCreated();
        $this->assertSame(['バスタオル'], $target->items()->pluck('name')->all());
    }

    public function test_運営の非公開・リストの削除・退会で公開内容も消え、通報もできなくなる(): void
    {
        $this->publishByApi()->assertOk();
        $this->app['auth']->forgetGuards();
        $this->postJson("/api/public/lists/{$this->list->id}/reports", ['reason' => ReportReason::cases()[0]->value])->assertNoContent();

        // D-48：運営が非公開にすると写しを消し、解いても自動では公開しない
        $this->artisan('lists:moderate', ['list' => $this->list->id])->assertSuccessful();
        $this->assertDatabaseMissing('public_lists', ['packing_list_id' => $this->list->id]);
        $this->getJson("/api/public/lists/{$this->list->id}")->assertNotFound();
        $this->postJson("/api/public/lists/{$this->list->id}/reports", ['reason' => ReportReason::cases()[0]->value])->assertNotFound();
        $this->artisan('lists:moderate', ['list' => $this->list->id, '--release' => true])->assertSuccessful();
        $this->assertFalse($this->list->fresh()->is_public);

        // リストの削除
        $this->publish($this->list);
        $this->list->delete();
        $this->assertSame(0, PublicList::count());
        $this->assertSame(0, PublicListItem::count());

        // 退会
        $other = PackingList::factory()->for($this->owner)->create();
        PackingListItem::factory()->for($other)->create();
        $this->publish($other);
        $this->actingAsUser($this->owner)->deleteJson('/api/me', ['password' => 'Password1!'])->assertNoContent();
        $this->assertSame(0, PublicList::count());
    }
}
