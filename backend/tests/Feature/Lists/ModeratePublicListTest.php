<?php

namespace Tests\Feature\Lists;

use App\Models\ListReport;
use App\Models\PackingList;
use App\Models\PackingListItem;
use App\Models\PublicList;
use App\Models\User;

/**
 * 公開IDで運営が公開を取り下げる管理コマンド（D-197・D-48・D-196・D-47）。
 */
class ModeratePublicListTest extends ListApiTestCase
{
    public function test_通報メールの公開_i_dで取り下げ元のリストを運営非公開にし同じ番号の別のリストは変えない(): void
    {
        // D-196：公開IDと元のリストIDは別の番号。通報メールの番号が別の人のリストIDと同じ場合を作る
        $sameNumber = PackingList::factory()->create();
        $owner = User::factory()->create();
        $list = PackingList::factory()->for($owner)->create(['grouping_revision' => 3]);
        PackingListItem::factory()->for($list)->create();
        $list->publicList()->forceCreate([
            'id' => $sameNumber->id, 'user_id' => $owner->id, 'title' => $list->title,
            'category_id' => $list->category_id, 'published_at' => now(), 'content_updated_at' => now(),
        ]);
        ListReport::create(['public_list_id' => $sameNumber->id, 'reason' => 'spam']);
        $other = $this->publish(PackingList::factory()->create());
        $sameNumberBefore = $sameNumber->fresh()->getAttributes();

        $this->artisan('public-lists:moderate', ['public_list' => (string) $sameNumber->id])
            ->expectsOutput("公開リストID {$sameNumber->id} を取り下げました。")
            ->expectsOutput("元のリストID {$list->id} を運営により非公開にしました。")
            ->assertSuccessful();

        $this->assertDatabaseMissing('public_lists', ['id' => $sameNumber->id]);
        $this->assertNotNull($list->fresh()->moderated_at);
        $this->assertSame(3, $list->fresh()->grouping_revision);
        $this->assertSame($sameNumberBefore, $sameNumber->fresh()->getAttributes());
        $this->assertTrue($other->fresh()->is_public);
        // D-196：通報は公開内容と一緒に消え、翌日の通知に残らない
        $this->assertDatabaseCount('list_reports', 0);

        $this->getJson("/api/public/lists/{$sameNumber->id}")->assertNotFound();
        // D-48：本人は公開し直せないが、閲覧・編集は続けられる
        $this->actingAsUser($owner)->postJson("/api/lists/{$list->id}/public-content")
            ->assertForbidden()->assertJsonPath('code', 'list_moderated');
        $this->getJson("/api/lists/{$list->id}")->assertOk();

        // 解除は元のリストIDで行い、解除しても自動では公開しない（D-136）
        $this->artisan('lists:moderate', ['list' => $list->id, '--release' => true])->assertSuccessful();
        $this->assertFalse($list->fresh()->is_public);
        $this->postJson("/api/lists/{$list->id}/public-content")->assertCreated();
    }

    public function test_元のリストを削除した公開内容も取り下げられる(): void
    {
        $list = $this->publish(PackingList::factory()->create());
        $publicId = $this->publicId($list);
        // D-260：整理で完全に消えた後
        $list->forceDelete();
        $this->assertDatabaseHas('public_lists', ['id' => $publicId, 'packing_list_id' => null]);

        $this->artisan('public-lists:moderate', ['public_list' => (string) $publicId])
            ->expectsOutput("公開リストID {$publicId} を取り下げました。")
            ->expectsOutput('元のリストは削除済みです。')
            ->assertSuccessful();

        $this->assertDatabaseMissing('public_lists', ['id' => $publicId]);
        $this->getJson("/api/public/lists/{$publicId}")->assertNotFound();
    }

    public function test_元のリストを削除して整理を待っている間に取り下げると、戻しても公開し直せない(): void
    {
        $owner = User::factory()->create();
        $list = $this->publish(PackingList::factory()->for($owner)->create());
        $publicId = $this->publicId($list);
        $this->actingAsUser($owner)->deleteJson("/api/lists/{$list->id}")->assertNoContent();
        // D-260：元のリストを削除しても、公開内容は出したまま（完全に消えた後と同じ、D-196）
        $this->getJson("/api/public/lists/{$publicId}")->assertOk();
        $this->getJson('/api/public/lists')->assertJsonPath('data.0.id', $publicId);

        $this->artisan('public-lists:moderate', ['public_list' => (string) $publicId])->assertSuccessful();

        $this->assertDatabaseMissing('public_lists', ['id' => $publicId]);
        $this->actingAsUser($owner)->postJson("/api/lists/{$list->id}/restore")->assertNoContent();
        $this->assertNotNull($list->fresh()->moderated_at);
        $this->postJson("/api/lists/{$list->id}/public-content")
            ->assertForbidden()->assertJsonPath('code', 'list_moderated');
    }

    public function test_不正な_i_dと存在しない_i_dでは失敗し何も変えない(): void
    {
        $list = $this->publish(PackingList::factory()->create());
        $publicId = $this->publicId($list);
        $before = $list->fresh()->getAttributes();

        foreach (['0', '-1', 'abc', "{$publicId}abc", ' '.$publicId, '9007199254740992'] as $id) {
            $this->artisan('public-lists:moderate', ['public_list' => $id])
                ->expectsOutput('有効な公開リストIDを指定してください。')->assertFailed();
        }
        $this->artisan('public-lists:moderate', ['public_list' => (string) ($publicId + 1000)])
            ->expectsOutput('公開リストが見つかりません。')->assertFailed();

        $this->assertSame($before, $list->fresh()->getAttributes());
        $this->assertTrue(PublicList::whereKey($publicId)->exists());
    }
}
