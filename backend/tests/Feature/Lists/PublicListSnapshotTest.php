<?php

namespace Tests\Feature\Lists;

use App\Models\ListReport;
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
    private function publishByApi(array $body = []): TestResponse
    {
        return $this->actingAsUser($this->owner)->postJson("/api/lists/{$this->list->id}/public-content", $body);
    }

    /**
     * @return list<string>
     */
    private function publicItemNames(): array
    {
        $this->app['auth']->forgetGuards();

        return array_column($this->withoutToken()->getJson("/api/public/lists/{$this->publicId($this->list)}")->assertOk()->json('data.items'), 'name');
    }

    public function test_公開した後に元のリストを変えても、公開内容は変わらない(): void
    {
        $this->publishByApi()->assertCreated();

        // 持ち物・グループ・並び順・名前・説明文・カテゴリー・チェックを変える
        $this->actingAsUser($this->owner)->patchJson("/api/items/{$this->towel->id}", ['name' => 'バスタオル', 'is_checked' => true])->assertOk();
        $this->postJson("/api/lists/{$this->list->id}/items", ['name' => '日焼け止め'])->assertCreated();
        $this->patchJson("/api/lists/{$this->list->id}", [
            'title' => '冬の旅行', 'description' => '変更', 'category_id' => $this->categoryId('買い物'),
        ])->assertOk();
        $this->group->update(['name' => '洗面用具']);

        $this->app['auth']->forgetGuards();
        $this->withoutToken()->getJson("/api/public/lists/{$this->publicId($this->list)}")->assertOk()
            ->assertJsonPath('data.title', '夏の旅行')
            ->assertJsonPath('data.description', '2泊3日')
            ->assertJsonPath('data.category.name', '旅行・お泊まり')
            ->assertJsonPath('data.groups.0.name', '洗面')
            ->assertJsonPath('data.groups.0.check_mode', 'repeat');
        $this->assertSame(['タオル', '着替え'], $this->publicItemNames());
        // 公開リスト一覧も、公開した時点の名前・カテゴリーで探す
        $this->getJson('/api/public/lists?keyword=夏')->assertJsonPath('data.0.id', $this->publicId($this->list));
        $this->getJson('/api/public/lists?keyword=冬')->assertJsonCount(0, 'data');
        $this->getJson('/api/public/lists?category_id='.$this->categoryId('買い物'))->assertJsonCount(0, 'data');
    }

    public function test_チェック状態・前回チェックした日・チェックした人・削除した持ち物は写さない(): void
    {
        $this->actingAsUser($this->owner)->patchJson("/api/items/{$this->towel->id}", ['is_checked' => true])->assertOk();
        PackingListItem::factory()->for($this->list)->create(['name' => '削除済み', 'deleted_at' => now()]);
        $this->group->update(['is_checked' => true]);

        $this->publishByApi()->assertCreated();

        $this->assertSame(['id', 'public_list_id', 'group_id', 'above_group_id', 'name', 'memo', 'sort_order', 'is_repeating'], array_keys(PublicListItem::firstOrFail()->getAttributes()));
        $this->assertSame(['タオル', '着替え'], $this->publicItemNames());
        foreach ($this->getJson("/api/public/lists/{$this->publicId($this->list)}")->json('data.items') as $item) {
            $this->assertSame(['id', 'name', 'memo', 'group_id', 'above_group_id', 'sort_order'], array_keys($item));
        }
        $this->assertArrayNotHasKey('is_checked', $this->getJson("/api/public/lists/{$this->publicId($this->list)}")->json('data.groups.0'));
    }

    public function test_公開内容の更新は公開先と初回公開日とコピー元と通報を維持する(): void
    {
        $published = $this->publishByApi()->assertCreated()->json('data');
        $id = $published['id'];
        $path = "/api/lists/{$this->list->id}/public-content";
        $copier = User::factory()->create();
        $this->app['auth']->forgetGuards();
        $copy = $this->actingAsUser($copier)
            ->postJson("/api/public/lists/{$id}/copy")->assertCreated()->json('data.id');
        $report = ListReport::create(['public_list_id' => $id, 'reason' => 'other']);

        $this->travel(1)->days();
        $this->list->update(['title' => '冬の旅行', 'description' => '3泊4日']);
        $this->group->update(['name' => '洗面用具']);
        $this->towel->update(['name' => 'バスタオル', 'memo' => '2枚', 'is_checked' => true]);
        $sourceUpdatedAt = $this->list->fresh()->updated_at->toJSON();

        $this->app['auth']->forgetGuards();
        $this->actingAsUser($this->owner)->postJson($path)->assertOk()
            ->assertJsonPath('data.title', '夏の旅行');
        $this->putJson($path)->assertOk()
            ->assertJsonPath('data.id', $id)
            ->assertJsonPath('data.title', '冬の旅行')
            ->assertJsonPath('data.published_at', $published['published_at'])
            ->assertJsonPath('data.content_updated_at', now()->toJSON());

        $this->getJson("/api/public/lists/{$id}")->assertOk()
            ->assertJsonPath('data.description', '3泊4日')
            ->assertJsonPath('data.groups.0.name', '洗面用具')
            ->assertJsonPath('data.items.0.name', 'バスタオル')
            ->assertJsonPath('data.items.0.memo', '2枚')
            ->assertJsonMissingPath('data.items.0.is_checked');
        $this->assertSame($id, $report->fresh()->public_list_id);
        $copiedList = PackingList::findOrFail($copy);
        $this->assertSame($copier->id, $copiedList->user_id);
        $this->assertSame($id, $copiedList->source_public_list_id);
        $this->assertTrue($copiedList->items()->where('name', 'タオル')->exists());
        $this->assertSame($sourceUpdatedAt, $this->list->fresh()->updated_at->toJSON());
    }

    public function test_公開内容の更新は既存の公開と本人の権限と項目を必要とする(): void
    {
        $path = "/api/lists/{$this->list->id}/public-content";
        $this->actingAsUser($this->owner)->putJson($path)->assertNotFound();
        $this->publishByApi()->assertCreated();
        $this->app['auth']->forgetGuards();
        $this->actingAsUser(User::factory()->create())->putJson($path)->assertNotFound();
        $this->app['auth']->forgetGuards();
        $this->actingAsUser($this->owner)->putJson($path, ['title' => '変更'])->assertUnprocessable();

        $this->postJson("/api/lists/{$this->list->id}/invite-link")->assertOk();
        $this->putJson($path)->assertUnprocessable()->assertJsonPath('code', 'list_collaborative');
        $this->deleteJson("/api/lists/{$this->list->id}/invite-link")->assertNoContent();
        $this->list->items()->delete();
        $this->putJson($path)->assertUnprocessable()->assertJsonPath('code', 'list_has_no_items');
        $this->assertSame(['タオル', '着替え'], $this->publicItemNames());
    }

    public function test_元を削除したあとも同じ番号で閲覧コピー取り込み通報ができる(): void
    {
        $publication = $this->publishByApi()->assertCreated()->json('data.id');
        $this->deleteJson("/api/lists/{$this->list->id}")->assertNoContent();

        $this->app['auth']->forgetGuards();
        $this->withoutToken()->getJson("/api/public/lists/{$publication}")->assertOk()
            ->assertJsonPath('data.title', '夏の旅行');
        $this->postJson("/api/public/lists/{$publication}/reports", ['reason' => 'other'])->assertNoContent();

        $copier = User::factory()->create();
        $id = $this->actingAsUser($copier)->postJson("/api/public/lists/{$publication}/copy")->assertCreated()->json('data.id');
        $copy = PackingList::findOrFail($id);
        $this->assertSame($publication, $copy->source_public_list_id);
        $this->assertSame(['タオル', '着替え'], $copy->items()->orderBy('sort_order')->pluck('name')->all());
        $this->getJson('/api/public/lists?sort=most_copied')->assertJsonPath('data.0.id', $publication);
        $item = PublicList::findOrFail($publication)->items()->where('name', 'タオル')->value('id');
        $this->postJson("/api/public/lists/{$publication}/items/import", [
            'item_ids' => [$item], 'destination_list_id' => $copy->id,
        ])->assertCreated();

        $this->app['auth']->forgetGuards();
        $this->getJson('/api/me/public-lists')->assertOk()->assertJsonCount(0, 'data');
        $this->deleteJson("/api/me/public-lists/{$publication}")->assertNotFound();
        $this->app['auth']->forgetGuards();
        $this->actingAsUser($this->owner)->getJson('/api/me/public-lists')->assertOk()
            ->assertJsonPath('data.0.id', $publication);
        $this->deleteJson("/api/me/public-lists/{$publication}")->assertNoContent();
        $this->getJson("/api/public/lists/{$publication}")->assertNotFound();
        $this->postJson("/api/public/lists/{$publication}/reports", ['reason' => 'other'])->assertNotFound();
        $this->postJson("/api/public/lists/{$publication}/copy")->assertNotFound();
        $this->postJson("/api/public/lists/{$publication}/items/import", [])->assertNotFound();
        $this->assertModelExists($copy);
        $this->assertNull($copy->fresh()->source_public_list_id);
    }

    /**
     * D-210：SC-21 は全部を1画面に出して絞り込むので、上限の100件（D-200）までを1回で返す。
     */
    public function test_本人の公開リストは上限の件数まで1回で新しい順に返す(): void
    {
        $rows = fn (User $user, int $count) => array_map(fn (int $number) => [
            'user_id' => $user->id, 'title' => '公開リスト'.$number, 'category_id' => $this->list->category_id,
            'published_at' => now()->subMinutes($number), 'content_updated_at' => now(),
        ], range(1, $count));
        PublicList::query()->insert($rows($this->owner, PublicList::MAX_PER_USER));
        PublicList::query()->insert($rows(User::factory()->create(), 1));

        $response = $this->actingAsUser($this->owner)->getJson('/api/me/public-lists')->assertOk()
            ->assertJsonCount(PublicList::MAX_PER_USER, 'data')
            ->assertJsonPath('meta.last_page', 1)->assertJsonPath('meta.total', PublicList::MAX_PER_USER);
        $this->assertSame(
            array_map(fn (int $number) => '公開リスト'.$number, range(1, PublicList::MAX_PER_USER)),
            array_column($response->json('data'), 'title'),
        );
    }

    public function test_公開し直すと新しい番号で今の内容を写す(): void
    {
        $id = $this->publishByApi()->assertCreated()->json('data.id');
        $this->list->update(['title' => '冬の旅行']);
        $this->publishByApi()->assertOk()->assertJsonPath('data.id', $id)->assertJsonPath('data.title', '夏の旅行');
        $this->deleteJson("/api/me/public-lists/{$id}")->assertNoContent();
        $this->assertModelExists($this->list);
        $this->travel(1)->hours();
        $newId = $this->publishByApi()->assertCreated()->assertJsonPath('data.title', '冬の旅行')->json('data.id');
        $this->assertNotSame($id, $newId);
        $this->getJson("/api/public/lists/{$id}")->assertNotFound();
    }

    public function test_退会では扱いを選び残すとアカウントを消しても同じ番号で閲覧できる(): void
    {
        $id = $this->publishByApi(['show_display_name' => true])->assertCreated()
            ->assertJsonPath('data.author_display_name', $this->owner->display_name)->json('data.id');
        $this->getJson('/api/me')->assertOk()->assertJsonPath('data.has_public_lists', true);
        $this->deleteJson('/api/me', ['password' => 'Password1!'])->assertUnprocessable()
            ->assertJsonValidationErrors('public_lists');
        $this->deleteJson('/api/me', ['password' => 'WrongPassword!', 'public_lists' => 'delete'])->assertUnprocessable();
        $this->assertModelExists($this->owner);
        $this->assertNotNull(PublicList::find($id));

        $this->deleteJson('/api/me', ['password' => 'Password1!', 'public_lists' => 'keep'])->assertNoContent();
        $this->assertModelMissing($this->owner);
        $this->assertModelMissing($this->list);
        $public = PublicList::findOrFail($id);
        $this->assertNull($public->user_id);
        $this->assertNull($public->packing_list_id);
        $this->app['auth']->forgetGuards();
        $this->withoutToken()->getJson("/api/public/lists/{$id}")->assertOk()
            ->assertJsonPath('data.title', '夏の旅行')->assertJsonPath('data.author_display_name', null);
        $this->getJson('/api/public/lists')->assertOk()->assertJsonPath('data.0.author_display_name', null);
    }

    public function test_表示名はリストごとの選択で公開し、現在の名前に連動する(): void
    {
        $this->publishByApi(['show_display_name' => 'true'])->assertUnprocessable()->assertJsonValidationErrors('show_display_name');
        $this->publishByApi(['author_display_name' => '任意の名前'])->assertUnprocessable()->assertJsonValidationErrors('author_display_name');
        $id = $this->publishByApi(['show_display_name' => true])->assertCreated()
            ->assertJsonPath('data.author_display_name', $this->owner->display_name)->json('data.id');
        $this->publishByApi(['show_display_name' => false])->assertOk()
            ->assertJsonPath('data.author_display_name', $this->owner->display_name);

        $privateNameList = PackingList::factory()->for($this->owner)->create();
        PackingListItem::factory()->for($privateNameList)->create();
        $hiddenId = $this->postJson("/api/lists/{$privateNameList->id}/public-content")->assertCreated()
            ->assertJsonPath('data.author_display_name', null)->json('data.id');
        $this->patchJson('/api/me', ['display_name' => '新しい表示名'])->assertOk();
        $this->putJson("/api/lists/{$this->list->id}/public-content")->assertOk()
            ->assertJsonPath('data.author_display_name', '新しい表示名');

        $this->app['auth']->forgetGuards();
        $this->withoutToken()->getJson("/api/public/lists/{$id}")->assertOk()
            ->assertJsonPath('data.author_display_name', '新しい表示名')
            ->assertJsonMissingPath('data.user_id')->assertJsonMissingPath('data.email')->assertJsonMissingPath('data.avatar');
        $this->getJson('/api/public/lists')->assertOk()
            ->assertJsonPath('data.0.author_display_name', null)->assertJsonPath('data.0.id', $hiddenId)
            ->assertJsonPath('data.1.author_display_name', '新しい表示名');
    }

    public function test_本人は元のリストを削除しても表示名を切り替えられる(): void
    {
        $id = $this->publishByApi()->assertCreated()->json('data.id');
        $this->deleteJson("/api/lists/{$this->list->id}")->assertNoContent();
        $path = "/api/me/public-lists/{$id}/display-name";
        $this->patchJson($path)->assertUnprocessable()->assertJsonValidationErrors('_form');
        $this->patchJson($path, ['show_display_name' => 1])->assertUnprocessable()->assertJsonValidationErrors('show_display_name');
        $owner = $this->owner;
        $this->app['auth']->forgetGuards();
        $this->actingAsUser(User::factory()->create())->patchJson($path, ['show_display_name' => true])->assertNotFound();
        $this->app['auth']->forgetGuards();
        $this->actingAsUser($owner)->patchJson($path, ['show_display_name' => true])->assertOk()
            ->assertJsonPath('data.author_display_name', $owner->display_name);
        $this->getJson('/api/me/public-lists')->assertOk()->assertJsonPath('data.0.author_display_name', $owner->display_name);
        $this->patchJson($path, ['show_display_name' => false])->assertOk()->assertJsonPath('data.author_display_name', null);
        $this->getJson("/api/public/lists/{$id}")->assertOk()->assertJsonPath('data.author_display_name', null);
    }
}
