<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\PackingListItem;
use App\Models\PublicListCopy;
use App\Models\PublicListLike;
use App\Models\User;
use Illuminate\Database\QueryException;

/**
 * F-42・SC-05・SC-10・SC-11・SC-21・API-05・14〜17・73・81〜85、C-03、D-117・D-196・D-203・D-204。
 */
class PublicListReactionsTest extends ListApiTestCase
{
    private User $owner;

    private PackingList $list;

    protected function setUp(): void
    {
        parent::setUp();

        $this->owner = User::factory()->create();
        $this->list = PackingList::factory()->for($this->owner)->create();
        PackingListItem::factory()->for($this->list)->create();
        $this->publish($this->list);
    }

    private function likeUrl(?PackingList $list = null): string
    {
        return "/api/public/lists/{$this->publicId($list ?? $this->list)}/like";
    }

    private function as(User $user): static
    {
        // 送る人を変えるたびに、前の人のログインを忘れる
        $this->app['auth']->forgetGuards();

        return $this->actingAsUser($user);
    }

    public function test_いいねすると数が増え、送り直しても1人1回で、取り消すと減る(): void
    {
        [$a, $b] = User::factory()->count(2)->create()->all();

        $this->as($a)->putJson($this->likeUrl())->assertOk()->assertExactJson(['data' => ['is_liked' => true, 'likes_count' => 1]]);
        $this->as($a)->putJson($this->likeUrl())->assertOk()->assertExactJson(['data' => ['is_liked' => true, 'likes_count' => 1]]);
        $this->as($b)->putJson($this->likeUrl())->assertOk()->assertExactJson(['data' => ['is_liked' => true, 'likes_count' => 2]]);
        $this->assertSame(2, PublicListLike::count());

        $this->as($a)->deleteJson($this->likeUrl())->assertOk()->assertExactJson(['data' => ['is_liked' => false, 'likes_count' => 1]]);
        // いいねしていなくても取り消しは成功にする
        $this->as($a)->deleteJson($this->likeUrl())->assertOk()->assertExactJson(['data' => ['is_liked' => false, 'likes_count' => 1]]);
        $this->assertDatabaseMissing('public_list_likes', ['user_id' => $a->id]);
        $this->assertDatabaseHas('public_list_likes', ['user_id' => $b->id, 'public_list_id' => $this->publicId($this->list)]);
    }

    public function test_同じ人のいいねは_d_bでも1行に限る(): void
    {
        $user = User::factory()->create();
        $row = ['public_list_id' => $this->publicId($this->list), 'user_id' => $user->id, 'created_at' => now()];
        PublicListLike::insert($row);

        $this->expectException(QueryException::class);
        PublicListLike::insert($row);
    }

    public function test_公開リスト詳細は見ている人のいいねと本人かを返し、ログインなし・期限切れは_false(): void
    {
        [$liker, $other] = User::factory()->count(2)->create()->all();
        $this->as($liker)->putJson($this->likeUrl())->assertOk();
        $url = "/api/public/lists/{$this->publicId($this->list)}";

        $this->as($liker)->getJson($url)->assertOk()
            ->assertJsonPath('data.likes_count', 1)->assertJsonPath('data.is_liked', true)->assertJsonPath('data.is_owner', false);
        $this->as($other)->getJson($url)->assertOk()
            ->assertJsonPath('data.is_liked', false)->assertJsonPath('data.is_owner', false);
        $this->as($this->owner)->getJson($url)->assertOk()
            ->assertJsonPath('data.likes_count', 1)->assertJsonPath('data.is_liked', false)->assertJsonPath('data.is_owner', true);
        $this->app['auth']->forgetGuards();
        $this->withHeader('Authorization', 'Bearer invalid-token')->getJson($url)->assertOk()
            ->assertJsonPath('data.is_liked', false)->assertJsonPath('data.is_owner', false);
        $this->app['auth']->forgetGuards();
        $this->withoutHeader('Authorization')->getJson($url)->assertOk()
            ->assertJsonPath('data.likes_count', 1)->assertJsonPath('data.is_liked', false)->assertJsonPath('data.is_owner', false);
    }

    public function test_自分の公開リストにはいいねできない(): void
    {
        $this->as($this->owner)->putJson($this->likeUrl())->assertUnprocessable()
            ->assertJsonPath('code', 'validation_error')
            ->assertJsonPath('errors._form.0', '自分の公開リストにはいいねできません。');
        $this->assertSame(0, PublicListLike::count());
    }

    public function test_ログインとメール認証を先に確かめ、公開していない・削除・取り下げた公開リストは404(): void
    {
        $this->putJson($this->likeUrl())->assertUnauthorized()->assertJsonPath('code', 'unauthenticated');
        $this->as(User::factory()->unverified()->create())->putJson($this->likeUrl())
            ->assertForbidden()->assertJsonPath('code', 'email_not_verified');

        $user = User::factory()->create();
        $moderated = PackingList::factory()->create();
        $this->publish($moderated);
        $moderated->forceFill(['moderated_at' => now()])->save();
        $deleted = PackingList::factory()->create();
        $this->publish($deleted);
        $deletedUrl = $this->likeUrl($deleted);
        $deleted->publicList()->delete();
        foreach ([$this->likeUrl($moderated), $deletedUrl, '/api/public/lists/999999/like'] as $url) {
            $this->as($user)->putJson($url)->assertNotFound()->assertJsonPath('code', 'not_found');
            $this->as($user)->deleteJson($url)->assertNotFound()->assertJsonPath('code', 'not_found');
        }
        $this->assertSame(0, PublicListLike::count());
    }

    public function test_本文での指定を未定義キーとして拒否する(): void
    {
        $user = User::factory()->create();
        $this->as($user)->putJson($this->likeUrl(), ['user_id' => $this->owner->id])->assertUnprocessable()
            ->assertJsonPath('code', 'validation_error')
            ->assertJsonPath('errors.user_id.0', 'この項目は送信できません。');
        $this->assertSame(0, PublicListLike::count());
    }

    public function test_コピーした人を記録し、本人とコピーできなかったときは数えない(): void
    {
        [$a, $full] = User::factory()->count(2)->create()->all();
        $copyUrl = "/api/public/lists/{$this->publicId($this->list)}/copy";

        $this->as($a)->postJson($copyUrl)->assertCreated();
        $this->as($a)->postJson($copyUrl)->assertCreated();
        $this->as($this->owner)->postJson($copyUrl)->assertCreated();
        // D-50：100件あってコピーできなかった人は記録しない
        PackingList::factory()->count(PackingList::MAX_PER_USER)->for($full)->create();
        $this->as($full)->postJson($copyUrl)->assertUnprocessable()->assertJsonPath('code', 'list_limit_reached');

        $this->assertSame([$a->id], PublicListCopy::pluck('user_id')->all());
        $this->as($a)->getJson("/api/public/lists/{$this->publicId($this->list)}")->assertJsonPath('data.copies_count', 1);
    }

    public function test_退会しても数は残り、ログインしていない人のいいねにはならない(): void
    {
        $leaver = User::factory()->create();
        $this->as($leaver)->putJson($this->likeUrl())->assertOk();
        $this->as($leaver)->postJson("/api/public/lists/{$this->publicId($this->list)}/copy")->assertCreated();

        $this->as($leaver)->deleteJson('/api/me', ['password' => 'password'])->assertNoContent();

        $this->assertDatabaseHas('public_list_likes', ['public_list_id' => $this->publicId($this->list), 'user_id' => null]);
        $this->assertDatabaseHas('public_list_copies', ['public_list_id' => $this->publicId($this->list), 'user_id' => null]);
        $this->app['auth']->forgetGuards();
        $this->withoutHeader('Authorization')->getJson("/api/public/lists/{$this->publicId($this->list)}")->assertOk()
            ->assertJsonPath('data.likes_count', 1)->assertJsonPath('data.copies_count', 1)->assertJsonPath('data.is_liked', false);
    }

    public function test_公開内容を更新しても数は残り、公開を削除すると記録も消える(): void
    {
        $fan = User::factory()->create();
        $this->as($fan)->putJson($this->likeUrl())->assertOk();
        $this->recordCopy($fan, $this->list);

        // API-73：公開IDを保つので、いいね・コピーした人の数も引き継ぐ
        $this->as($this->owner)->putJson("/api/lists/{$this->list->id}/public-content")->assertOk()
            ->assertJsonPath('data.likes_count', 1)->assertJsonPath('data.copies_count', 1);

        $this->as($this->owner)->deleteJson("/api/me/public-lists/{$this->publicId($this->list)}")->assertNoContent();
        $this->assertSame(0, PublicListLike::count());
        $this->assertSame(0, PublicListCopy::count());
    }

    public function test_本人の公開リスト・表示名の切り替え・公開の送り直しも数を返す(): void
    {
        [$a, $b] = User::factory()->count(2)->create()->all();
        $this->as($a)->putJson($this->likeUrl())->assertOk();
        $this->as($b)->putJson($this->likeUrl())->assertOk();
        $this->recordCopy($a, $this->list);
        $id = $this->publicId($this->list);

        $this->as($this->owner)->getJson('/api/me/public-lists')->assertOk()
            ->assertJsonPath('data.0.id', $id)->assertJsonPath('data.0.likes_count', 2)->assertJsonPath('data.0.copies_count', 1);
        $this->as($this->owner)->patchJson("/api/me/public-lists/{$id}/display-name", ['show_display_name' => true])->assertOk()
            ->assertJsonPath('data.likes_count', 2)->assertJsonPath('data.copies_count', 1);
        $this->as($this->owner)->postJson("/api/lists/{$this->list->id}/public-content")->assertOk()
            ->assertJsonPath('data.likes_count', 2)->assertJsonPath('data.copies_count', 1);

        // 新しく公開したリストは0から始まる
        $new = PackingList::factory()->for($this->owner)->create();
        PackingListItem::factory()->for($new)->create();
        $this->as($this->owner)->postJson("/api/lists/{$new->id}/public-content")->assertCreated()
            ->assertJsonPath('data.likes_count', 0)->assertJsonPath('data.copies_count', 0);
    }

    public function test_自分のリスト一覧は公開リストの件数と、いいね・コピーした人の合計を返す(): void
    {
        $this->as($this->owner)->getJson('/api/lists')->assertOk()
            ->assertJsonPath('meta.public_lists_summary', ['lists_count' => 1, 'likes_count' => 0, 'copies_count' => 0]);

        [$a, $b] = User::factory()->count(2)->create()->all();
        $second = PackingList::factory()->for($this->owner)->create();
        $this->publish($second);
        $this->as($a)->putJson($this->likeUrl())->assertOk();
        $this->as($b)->putJson($this->likeUrl())->assertOk();
        $this->as($a)->putJson($this->likeUrl($second))->assertOk();
        // 同じ人でも、別の公開リストのコピーはそれぞれ数える
        $this->recordCopy($a, $this->list);
        $this->recordCopy($a, $second);
        // ほかの人の公開リストの数は入れない
        $others = PackingList::factory()->for($a)->create();
        $this->publish($others);
        $this->as($b)->putJson($this->likeUrl($others))->assertOk();

        $this->as($this->owner)->getJson('/api/lists')->assertOk()
            ->assertJsonPath('meta.list_sort', 'updated_newest')
            ->assertJsonPath('meta.public_lists_summary', ['lists_count' => 2, 'likes_count' => 3, 'copies_count' => 2]);
        $this->as(User::factory()->create())->getJson('/api/lists')->assertOk()
            ->assertJsonPath('meta.public_lists_summary', ['lists_count' => 0, 'likes_count' => 0, 'copies_count' => 0]);
    }
}
