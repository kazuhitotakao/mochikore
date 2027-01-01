<?php

namespace Tests\Feature\Lists;

use App\Http\Resources\PackingListItemResource;
use App\Models\Category;
use App\Models\PackingList;
use App\Models\PackingListItem;
use App\Models\PublicListCopy;
use App\Models\User;
use App\Services\AuthService;
use Database\Seeders\CategorySeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\RateLimiter;
use Tests\TestCase;

/**
 * リスト関連APIのテストで共通の準備。カテゴリーは Seeder で登録する（利用者は追加できない）。
 */
abstract class ListApiTestCase extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->seed(CategorySeeder::class);
    }

    protected function categoryId(string $name): int
    {
        return Category::where('name', $name)->value('id');
    }

    /**
     * 本番と同じトークンの発行（D-78）で、その利用者として送る。
     */
    protected function actingAsUser(User $user): static
    {
        return $this->withToken(app(AuthService::class)->issueToken($user));
    }

    /**
     * D-309：写真の読み取りを使える人にする（環境変数 AI_ALLOWED_USER_IDS に番号を書いたのと同じ）。渡した人だけになる。
     */
    protected function allowPhotoReading(User ...$users): void
    {
        config(['photo_reading.allowed_user_ids' => array_map(fn (User $user) => $user->id, $users)]);
    }

    /**
     * 写真の読み取りを使える利用者を1人作る。
     */
    protected function photoReadingUser(): User
    {
        $user = User::factory()->create();
        $this->allowPhotoReading($user);

        return $user;
    }

    /**
     * D-130・D-223・D-266：checked_by・edited_by の応答の形（表示名と色の番号）を、渡した順に返す。
     * 色の番号は同じリストの人たちの中で決まるので、そのリストの所有者とメンバーをまとめて渡す。
     * 番号の決まりそのものは MemberColorTest で確かめる。
     *
     * @return list<array{display_name: string, color: int}>
     */
    protected function memberNames(User ...$people): array
    {
        $colors = PackingListItemResource::memberColors(collect($people)->pluck('id'));

        return array_map(fn (User $user) => ['display_name' => $user->display_name, 'color' => $colors[$user->id]], $people);
    }

    /**
     * D-203：公開リストをコピーした人の記録を、コピーの操作（API-17）なしで用意する。
     */
    protected function recordCopy(User $user, PackingList $published): void
    {
        PublicListCopy::insert(['public_list_id' => $this->publicId($published), 'user_id' => $user->id, 'created_at' => now()]);
    }

    /**
     * D-97 の安全上限を確かめるため、削除していない持ち物をまとめて入れる。1件ずつ作ると遅いため。
     */
    protected function fillItems(PackingList $list, int $count): void
    {
        $now = now();
        foreach (array_chunk(range(1, $count), 500) as $numbers) {
            PackingListItem::insert(array_map(fn (int $number) => [
                'packing_list_id' => $list->id,
                'name' => '持ち物'.$number,
                'sort_order' => $number,
                'is_checked' => false,
                'created_at' => $now,
                'updated_at' => $now,
            ], $numbers));
        }
    }

    /**
     * D-97：この1時間に、すでに $count 件の持ち物を増やした状態にする。
     */
    protected function useItemAdditions(User $user, int $count): void
    {
        RateLimiter::increment(self::itemAdditionKey($user), 3600, $count);
    }

    protected function itemAdditions(User $user): int
    {
        return (int) RateLimiter::attempts(self::itemAdditionKey($user));
    }

    private static function itemAdditionKey(User $user): string
    {
        return 'item-additions:'.$user->id;
    }
}
