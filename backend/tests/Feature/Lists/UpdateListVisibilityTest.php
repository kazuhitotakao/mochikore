<?php

namespace Tests\Feature\Lists;

use App\Enums\ApiErrorCode;
use App\Exceptions\ApiException;
use App\Models\PackingList;
use App\Models\PackingListItem;
use App\Models\PublicList;
use App\Models\User;
use App\Services\PackingListService;
use App\Services\PublicListService;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;

/**
 * F-08・API-14・V-07・C-01〜08、D-24・42・43・48・50・85・92・136。
 */
class UpdateListVisibilityTest extends ListApiTestCase
{
    private User $user;

    private PackingList $list;

    protected function setUp(): void
    {
        parent::setUp();
        $this->user = User::factory()->create();
        $this->list = PackingList::factory()->for($this->user)->create([
            'grouping_revision' => 5,
            'updated_at' => now()->subDay(),
        ]);
    }

    public function test_チェック済みを含む項目を公開でき元のリストの更新日時は変えない(): void
    {
        $item = PackingListItem::factory()->for($this->list)->create(['is_checked' => true]);
        $before = $item->fresh()->getAttributes();

        $listBefore = $this->list->fresh()->updated_at;
        $response = $this->publishByApi()->assertCreated();
        // D-136：公開すると、そのときの内容を写す。公開内容を保存した日時も返す
        $public = $this->list->publicList()->sole();
        $response->assertJsonPath('data.id', $public->id)->assertJsonPath('data.published_at', $public->published_at->toJSON());
        $this->assertSame([$item->name], $public->items()->pluck('name')->all());

        $list = $this->list->fresh();
        $this->assertTrue($list->is_public);
        $this->assertTrue($list->updated_at->equalTo($listBefore));
        $this->assertSame(5, $list->grouping_revision);
        $this->assertSame($before, $item->fresh()->getAttributes());
    }

    public function test_元のリストが0件でも本人は公開内容を削除できる(): void
    {
        $this->publish($this->list);
        $this->actingAsUser($this->user)->deleteJson("/api/me/public-lists/{$this->publicId($this->list)}")->assertNoContent();
        // D-136：非公開にすると公開用の写しを消す
        $this->assertDatabaseMissing('public_lists', ['packing_list_id' => $this->list->id]);
        $this->assertFalse($this->list->fresh()->is_public);
        $this->assertSame(5, $this->list->fresh()->grouping_revision);
    }

    public function test_公開を送り直しても公開日時を変えない(): void
    {
        $before = $this->list->fresh()->getAttributes();
        PackingListItem::factory()->for($this->list)->create();
        $id = $this->publishByApi()->assertCreated()->json('data.id');
        $this->travel(1)->hours();
        $this->publishByApi()->assertOk()->assertJsonPath('data.id', $id);
        $this->assertSame($before, $this->list->fresh()->getAttributes());
    }

    public function test_公開リストが100件あると新しく公開できず何も作らない(): void
    {
        // D-200：元のリストを消した公開（packing_list_id が null）も本人の数に入る
        $this->createPublicLists($this->user, PublicList::MAX_PER_USER);
        PackingListItem::factory()->for($this->list)->create();
        $before = $this->list->fresh()->getAttributes();

        $this->publishByApi()->assertUnprocessable()->assertExactJson([
            'message' => '公開リストは100件までです。「自分の公開リスト」で削除してから公開してください。',
            'code' => 'public_list_limit_reached',
        ]);
        $this->assertSame(PublicList::MAX_PER_USER, PublicList::query()->where('user_id', $this->user->id)->count());
        $this->assertNull($this->list->publicList()->first());
        $this->assertSame($before, $this->list->fresh()->getAttributes());
    }

    public function test_99件なら公開でき、公開済みのリストは上限でも同じ公開を返す(): void
    {
        // ほかの人の公開・退会で残した公開（持ち主なし）は数えない
        $this->createPublicLists($this->user, PublicList::MAX_PER_USER - 1);
        $this->createPublicLists(User::factory()->create(), 1);
        $this->createPublicLists(null, 1);
        PackingListItem::factory()->for($this->list)->create();

        $id = $this->publishByApi()->assertCreated()->json('data.id');
        $this->assertSame(PublicList::MAX_PER_USER, PublicList::query()->where('user_id', $this->user->id)->count());
        // 送り直し（API-14）と公開内容の更新（API-73）は数を増やさないので、上限でも使える
        $this->publishByApi()->assertOk()->assertJsonPath('data.id', $id);
        $this->actingAsUser($this->user)->putJson("/api/lists/{$this->list->id}/public-content")->assertOk()->assertJsonPath('data.id', $id);
    }

    public function test_削除済みの持ち物だけでは公開できず何も変えない(): void
    {
        PackingListItem::factory()->for($this->list)->create(['deleted_at' => now()]);
        $before = $this->list->fresh()->getAttributes();

        $this->publishByApi()->assertUnprocessable()->assertExactJson([
            'message' => '公開するには項目が1件以上必要です。',
            'code' => 'list_has_no_items',
        ]);
        $this->assertSame($before, $this->list->fresh()->getAttributes());
    }

    public function test_運営が非公開にしたリストは公開できない(): void
    {
        PackingListItem::factory()->for($this->list)->create();
        $this->list->forceFill(['moderated_at' => now()])->save();
        $before = $this->list->fresh()->getAttributes();

        $this->publishByApi()->assertForbidden()->assertExactJson([
            'message' => 'このリストは運営により非公開になっています。',
            'code' => 'list_moderated',
        ]);
        $this->assertSame($before, $this->list->fresh()->getAttributes());
    }

    public function test_取得後に最後の持ち物が削除されても古い状態で公開しない(): void
    {
        $item = PackingListItem::factory()->for($this->list)->create();
        $stale = $this->list->fresh();
        $this->actingAsUser($this->user)->deleteJson("/api/items/{$item->id}")->assertOk();
        $before = $this->list->fresh()->getAttributes();

        try {
            app(PublicListService::class)->publish($this->user, $stale);
            $this->fail('削除後の公開を拒否する必要があります。');
        } catch (ApiException $error) {
            $this->assertSame(ApiErrorCode::ListHasNoItems, $error->errorCode);
        }
        $this->assertSame($before, $this->list->fresh()->getAttributes());
    }

    public function test_取得後に運営が非公開にしても古い状態で公開しない(): void
    {
        PackingListItem::factory()->for($this->list)->create();
        $stale = $this->list->fresh();
        app(PackingListService::class)->moderate($this->list, false);
        $before = $this->list->fresh()->getAttributes();

        try {
            app(PublicListService::class)->publish($this->user, $stale);
            $this->fail('運営による非公開を優先する必要があります。');
        } catch (ApiException $error) {
            $this->assertSame(ApiErrorCode::ListModerated, $error->errorCode);
        }
        $this->assertSame($before, $this->list->fresh()->getAttributes());
    }

    /**
     * @return array<string, array{array<string, mixed>, string, string}>
     */
    public static function invalidInputs(): array
    {
        return [
            '旧スイッチ' => [['is_public' => true], 'is_public', 'この項目は送信できません。'],
            '未定義キー' => [['title' => '不正な変更'], 'title', 'この項目は送信できません。'],
            '運営非公開を解除' => [['moderated_at' => null], 'moderated_at', 'この項目は送信できません。'],
        ];
    }

    /**
     * @param  array<string, mixed>  $body
     */
    #[DataProvider('invalidInputs')]
    public function test_型や未定義キーの違反は公開条件より先に422で拒否する(array $body, string $field, string $message): void
    {
        $this->list->forceFill(['moderated_at' => now()])->save();
        $before = $this->list->fresh()->getAttributes();

        $this->actingAsUser($this->user)->postJson("/api/lists/{$this->list->id}/public-content", $body)
            ->assertUnprocessable()
            ->assertJsonPath('code', 'validation_error')
            ->assertJsonPath("errors.{$field}", [$message]);
        $this->assertSame($before, $this->list->fresh()->getAttributes());
    }

    public function test_他人の公開・非公開リストは存在しないリストと同じ404(): void
    {
        foreach ([true, false] as $isPublic) {
            $other = PackingList::factory()->create();
            if ($isPublic) {
                $this->publish($other);
            }
            $before = $other->fresh()->getAttributes();
            $this->actingAsUser($this->user)->postJson("/api/lists/{$other->id}/public-content")
                ->assertNotFound()->assertExactJson(['message' => 'ページが見つかりません。', 'code' => 'not_found']);
            $this->assertSame($before, $other->fresh()->getAttributes());
        }
        $this->actingAsUser($this->user)->postJson('/api/lists/999999/public-content')
            ->assertNotFound()->assertExactJson(['message' => 'ページが見つかりません。', 'code' => 'not_found']);
    }

    public function test_未認証なら403で変えない(): void
    {
        $user = User::factory()->unverified()->create();
        $list = PackingList::factory()->for($user)->create();
        $this->actingAsUser($user)->postJson("/api/lists/{$list->id}/public-content")
            ->assertForbidden()->assertJsonPath('code', 'email_not_verified');
        $this->assertFalse($list->fresh()->is_public);
    }

    public function test_未ログインなら401(): void
    {
        $this->postJson("/api/lists/{$this->list->id}/public-content")
            ->assertUnauthorized()->assertJsonPath('code', 'unauthenticated');
    }

    private function publishByApi(): TestResponse
    {
        return $this->actingAsUser($this->user)->postJson("/api/lists/{$this->list->id}/public-content");
    }

    /**
     * 元のリストを消した後の公開内容（packing_list_id が null）を作る。$user が null なら退会で残した公開。
     */
    private function createPublicLists(?User $user, int $count): void
    {
        PublicList::query()->insert(array_fill(0, $count, [
            'user_id' => $user?->id,
            'title' => '公開',
            'category_id' => $this->list->category_id,
            'published_at' => now(),
            'content_updated_at' => now(),
        ]));
    }
}
