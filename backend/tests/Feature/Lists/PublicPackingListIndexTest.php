<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\PackingListItem;
use App\Models\PublicList;
use App\Models\PublicListCopy;
use App\Models\User;
use PHPUnit\Framework\Attributes\DataProvider;

/**
 * F-09・SC-10・API-15、V-15・V-25・C-01〜08、D-18・23・32・53・63・81・92・117・136・203・207・208。
 */
class PublicPackingListIndexTest extends ListApiTestCase
{
    public function test_ログインなしで公開リストだけを公開用の項目で返す(): void
    {
        $list = $this->publish(PackingList::factory()->create(['description' => '公開する説明']));
        PackingListItem::factory()->for($list)->create(['is_checked' => true]);
        PackingList::factory()->create(['title' => '非公開']);
        $this->publish(PackingList::factory()->create(['title' => '運営非公開', 'moderated_at' => now()]));

        $response = $this->getJson('/api/public/lists')->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('meta.per_page', 20)
            ->assertJsonStructure(['data', 'links' => ['first', 'last', 'prev', 'next'], 'meta' => ['current_page', 'last_page', 'per_page', 'total']]);

        $this->assertSame([
            'id' => $this->publicId($list),
            'title' => $list->title,
            'description' => '公開する説明',
            'author_display_name' => null,
            'category' => ['id' => $list->category->id, 'name' => $list->category->name],
            'published_at' => $list->publicList->published_at->toJSON(),
            'likes_count' => 0,
            'copies_count' => 0,
            // D-82：タグを付けていなければ空
            'tags' => [],
        ], $response->json('data.0'));
    }

    public function test_メール未認証でも期限切れのトークンでも公開一覧は閲覧できる(): void
    {
        $this->publish(PackingList::factory()->create());
        $this->actingAsUser(User::factory()->unverified()->create())->getJson('/api/public/lists')->assertOk();
        $this->withHeader('Authorization', 'Bearer invalid-token')->getJson('/api/public/lists')->assertOk();
    }

    public function test_キーワードとカテゴリーを組み合わせリスト名だけを検索する(): void
    {
        $category = $this->categoryId('旅行・お泊まり');
        $expected = $this->publish(PackingList::factory()->create(['title' => '週末の旅行', 'category_id' => $category]));
        $this->publish(PackingList::factory()->create(['title' => '旅行の買い物', 'category_id' => $this->categoryId('買い物')]));
        $description = $this->publish(PackingList::factory()->create(['title' => '準備', 'description' => '旅行', 'category_id' => $category]));
        PackingListItem::factory()->for($description)->create(['name' => '旅行']);
        PackingList::factory()->create(['title' => '旅行', 'category_id' => $category]);

        $this->getJson($this->url(['keyword' => ' 旅行 ', 'category_id' => $category]))
            ->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $this->publicId($expected));
    }

    /**
     * @return array<string, array{string}>
     */
    public static function literalKeywords(): array
    {
        return ['%' => ['%'], '_' => ['_'], 'escape' => ['!'], 'backslash' => ['\\'], 'combined' => ['!%_'], 'quote' => ["' OR 1=1 --"]];
    }

    #[DataProvider('literalKeywords')]
    public function test_ワイルドカードと_sq_lに似た入力も文字として検索する(string $keyword): void
    {
        $expected = $this->publish(PackingList::factory()->create(['title' => '前'.$keyword.'後']));
        $this->publish(PackingList::factory()->create(['title' => '前後']));
        $this->publish(PackingList::factory()->create(['title' => '無関係なリスト']));

        $this->getJson($this->url(['keyword' => $keyword]))
            ->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $this->publicId($expected));
    }

    public function test_最初に公開した日時が新しい順に20件ずつ返し検索条件もページ移動に保つ(): void
    {
        $user = User::factory()->create();
        $category = $this->categoryId('旅行・お泊まり');
        $lists = [];
        for ($i = 0; $i < 23; $i++) {
            // D-23・D-136：作成した順とは逆に公開しても、最初に公開した日時の順に並ぶ
            $lists[] = $this->publish(PackingList::factory()->for($user)->create([
                'title' => '旅行'.$i,
                'category_id' => $category,
                'created_at' => now()->subDays($i),
            ]), now()->subDays(23 - $i));
        }
        $lists[0]->update(['title' => '旅行を編集しました']);
        $filters = ['keyword' => '旅行', 'category_id' => $category];
        $expected = array_reverse(array_map(fn (PackingList $list) => $this->publicId($list), $lists));

        $first = $this->getJson($this->url($filters))->assertOk()->assertJsonCount(20, 'data')
            ->assertJsonPath('meta.current_page', 1)->assertJsonPath('meta.last_page', 2)->assertJsonPath('meta.total', 23);
        $this->assertSame(array_slice($expected, 0, 20), array_column($first->json('data'), 'id'));
        parse_str(parse_url($first->json('links.next'), PHP_URL_QUERY), $query);
        $this->assertSame('旅行', $query['keyword']);
        $this->assertSame((string) $category, $query['category_id']);
        $this->assertSame('2', $query['page']);

        $second = $this->getJson($this->url([...$filters, 'page' => 2]))->assertOk()->assertJsonCount(3, 'data')
            ->assertJsonPath('links.next', null)->assertJsonPath('meta.current_page', 2);
        $this->assertSame(array_slice($expected, 20), array_column($second->json('data'), 'id'));
    }

    public function test_同じ公開日時では_i_dが大きい順に返す(): void
    {
        $lists = PackingList::factory()->count(3)->create();
        $publishedAt = now()->subDay();
        $lists->each(fn (PackingList $list) => $this->publish($list, $publishedAt));
        $response = $this->getJson('/api/public/lists')->assertOk();
        $this->assertSame($lists->map(fn (PackingList $list) => $this->publicId($list))->reverse()->values()->all(), array_column($response->json('data'), 'id'));
    }

    public function test_よくコピーされている順はコピーした人の数が多い順で、同じ数なら新しい順(): void
    {
        [$owner, $a, $b, $c] = User::factory()->count(4)->create()->all();
        $public = fn (int $daysAgo) => $this->publish(PackingList::factory()->for($owner)->create(), now()->subDays($daysAgo));
        // D-203：コピーした人は、公開リストのコピー（API-17）で記録する
        $copy = function (User $user, PackingList $source): PackingList {
            $this->app['auth']->forgetGuards();
            $id = $this->actingAsUser($user)->postJson("/api/public/lists/{$this->publicId($source)}/copy")->assertCreated()->json('data.id');

            return PackingList::findOrFail($id);
        };
        $oldest = $public(5);
        $most = $public(4);
        $deletedCopy = $public(3);
        $none = $public(2);
        $newest = $public(1);
        // 同じ人が何回コピーしても1人。本人のコピーは数えない
        $copy($a, $oldest);
        $copy($a, $oldest);
        $copy($b, $oldest);
        $copy($owner, $oldest);
        $copy($owner, $none);
        // D-116：本人の複製はコピー元を記録しないので数えない
        $this->app['auth']->forgetGuards();
        $this->actingAsUser($owner)->postJson("/api/lists/{$none->id}/duplicate", ['title' => '本人の複製'])->assertCreated();
        foreach ([$a, $b, $c] as $user) {
            $copy($user, $most);
        }
        // D-203：コピーを削除しても減らない（一度でもコピーした人の数）
        $copy($a, $deletedCopy);
        $copy($b, $deletedCopy)->delete();
        // D-196：限定公開のリンクからのコピーは、公開内容からのコピーに数えない
        $newest->forceFill(['share_token' => str_repeat('s', PackingList::SHARE_TOKEN_LENGTH)])->save();
        $this->app['auth']->forgetGuards();
        $this->actingAsUser($c)->postJson('/api/shared/lists/'.$newest->share_token.'/copy')->assertCreated();
        $this->app['auth']->forgetGuards();

        $response = $this->getJson($this->url(['sort' => 'most_copied']))->assertOk();
        $this->assertSame(
            [$this->publicId($most), $this->publicId($deletedCopy), $this->publicId($oldest), $this->publicId($newest), $this->publicId($none)],
            array_column($response->json('data'), 'id'),
        );
        // D-203：いいねとコピーした人の数を返す（D-63・D-117 を変更）
        $this->assertSame([3, 2, 2, 0, 0], array_column($response->json('data'), 'copies_count'));
        $this->assertSame(['id', 'title', 'description', 'author_display_name', 'category', 'published_at', 'likes_count', 'copies_count', 'tags'], array_keys($response->json('data.0')));

        // 新しい順（コピーが集まるまでは省略も同じ、D-208）は、コピーの数に関係なく最初に公開した日時が新しい順
        $newestOrder = [$this->publicId($newest), $this->publicId($none), $this->publicId($deletedCopy), $this->publicId($most), $this->publicId($oldest)];
        foreach ([[], ['sort' => 'newest']] as $filters) {
            $this->assertSame($newestOrder, array_column($this->getJson($this->url($filters))->json('data'), 'id'));
        }
    }

    public function test_よくコピーされている順も検索条件と組み合わせ、ページ移動に並び順を保つ(): void
    {
        $owner = User::factory()->create();
        $copier = User::factory()->create();
        $category = $this->categoryId('旅行・お泊まり');
        $lists = PackingList::factory()->count(21)->for($owner)->sequence(fn ($sequence) => [
            'title' => '旅行'.$sequence->index,
            'created_at' => now()->subDays(30 - $sequence->index),
        ])->create(['category_id' => $category]);
        $lists->each(fn (PackingList $list) => $this->publish($list, $list->created_at));
        $this->publish(PackingList::factory()->create(['title' => '旅行（別のカテゴリー）', 'category_id' => $this->categoryId('買い物')]));
        $this->recordCopy($copier, $lists[0]);
        $filters = ['keyword' => '旅行', 'category_id' => $category, 'sort' => ' most_copied '];

        $first = $this->getJson($this->url($filters))->assertOk()->assertJsonCount(20, 'data')->assertJsonPath('meta.total', 21);
        // コピーされた一番古いリストが先頭で、残りは新しい順
        $this->assertSame($this->publicId($lists[0]), $first->json('data.0.id'));
        $this->assertSame($this->publicId($lists[20]), $first->json('data.1.id'));
        parse_str(parse_url($first->json('links.next'), PHP_URL_QUERY), $query);
        $this->assertSame('most_copied', $query['sort']);
        $this->assertSame('2', $query['page']);
        $this->getJson($this->url([...$filters, 'page' => 2]))->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $this->publicId($lists[1]));
    }

    public function test_カテゴリーごとの件数は公開リストが全体で100件になってから返す(): void
    {
        $travel = $this->categoryId('旅行・お泊まり');
        $shopping = $this->categoryId('買い物');
        $this->insertPublicLists(96, $travel);
        // 元のリストを消した公開リスト（D-196）も、見られるので数える
        $this->insertPublicLists(2, $shopping);
        $this->publish(PackingList::factory()->create(['title' => '買い物メモ', 'category_id' => $shopping]));
        // 見られないものは数えない：公開していないリストと、運営が非公開にしたリスト（D-48）
        PackingList::factory()->create(['category_id' => $shopping]);
        $this->publish(PackingList::factory()->create(['category_id' => $shopping, 'moderated_at' => now()]));

        $this->getJson('/api/public/lists')->assertOk()
            ->assertJsonPath('meta.total', 99)
            ->assertJsonPath('meta.category_counts', null);

        $this->insertPublicLists(1, $travel);

        $expected = [
            ['category_id' => $travel, 'lists_count' => 97],
            ['category_id' => $shopping, 'lists_count' => 3],
        ];
        $this->getJson('/api/public/lists')->assertOk()
            ->assertJsonPath('meta.total', 100)
            ->assertJsonPath('meta.per_page', 20)
            ->assertJsonPath('meta.category_counts', $expected);

        // 絞り込んでも・結果が0件でも、件数はカテゴリーの全部の数のまま
        foreach ([['keyword' => 'メモ'], ['category_id' => $shopping], ['keyword' => 'ないない'], ['sort' => 'most_copied', 'page' => 2]] as $filters) {
            $this->getJson($this->url($filters))->assertOk()->assertJsonPath('meta.category_counts', $expected);
        }

        // 減って100件を下回ったら、また返さない
        PublicList::query()->where('category_id', $shopping)->delete();
        $this->getJson('/api/public/lists')->assertOk()->assertJsonPath('meta.category_counts', null);
    }

    public function test_並び順を選んでいなければ3人以上にコピーされた公開リストが20件そろってからよくコピーされている順にする(): void
    {
        $category = $this->categoryId('旅行・お泊まり');
        // 番号の小さいものほど新しく公開した形にし、番号の大きいものほど多くコピーされた形にする
        $lists = [];
        for ($i = 0; $i < 22; $i++) {
            $lists[] = $this->publish(PackingList::factory()->create(['title' => '旅行'.$i, 'category_id' => $category]), now()->subDays($i));
        }
        $ids = array_map(fn (PackingList $list) => $this->publicId($list), $lists);
        // 3人にコピーされたものが19件（番号3〜21）と、2人までのもの（番号0は0人、1は1人、2は2人）
        $this->insertCopies($ids[1], 1);
        $this->insertCopies($ids[2], 2);
        foreach (range(3, 21) as $number) {
            $this->insertCopies($ids[$number], $number === 21 ? 5 : 3);
        }
        // 見られないものは数えない：運営が非公開にしたリスト（D-48）
        $moderated = $this->publish(PackingList::factory()->create(['category_id' => $category, 'moderated_at' => now()]));
        $this->insertCopies($this->publicId($moderated), 3);

        $newest = $this->getJson('/api/public/lists')->assertOk()->assertJsonPath('meta.sort', 'newest');
        $this->assertSame(array_slice($ids, 0, 20), array_column($newest->json('data'), 'id'));

        // 退会した人のコピー（D-203）も数え、3人以上が20件になったら入れ替える
        $this->insertCopies($ids[2], 1);
        $expected = [$ids[21], ...array_slice($ids, 2, 19), $ids[1], $ids[0]];
        $first = $this->getJson('/api/public/lists')->assertOk()
            ->assertJsonPath('meta.sort', 'most_copied')->assertJsonPath('meta.total', 22)->assertJsonPath('meta.per_page', 20);
        $this->assertSame(array_slice($expected, 0, 20), array_column($first->json('data'), 'id'));
        $second = $this->getJson($first->json('links.next'))->assertOk()->assertJsonPath('meta.sort', 'most_copied');
        $this->assertSame(array_slice($expected, 20), array_column($second->json('data'), 'id'));

        // 絞り込んだ結果が少なくても、条件によって並び順を変えない
        $this->getJson($this->url(['keyword' => '旅行1', 'category_id' => $category]))->assertOk()
            ->assertJsonPath('meta.sort', 'most_copied')->assertJsonPath('data.10.id', $ids[1]);
        // 選んだ並び順を優先する
        $chosen = $this->getJson($this->url(['sort' => 'newest']))->assertOk()->assertJsonPath('meta.sort', 'newest');
        $this->assertSame(array_slice($ids, 0, 20), array_column($chosen->json('data'), 'id'));

        // 公開リストが消えて20件を下回ったら、新しい順へ戻す
        PublicList::query()->whereKey($ids[21])->delete();
        $this->getJson('/api/public/lists')->assertOk()->assertJsonPath('meta.sort', 'newest')->assertJsonPath('data.0.id', $ids[0]);
    }

    public function test_ページを移る間に選んでいないときの並びが変わっても見ていた並び順を保つ(): void
    {
        $category = $this->categoryId('旅行・お泊まり');
        $this->insertPublicLists(21, $category);
        $ids = PublicList::query()->orderByDesc('id')->pluck('id')->all();
        $next = $this->getJson('/api/public/lists')->assertOk()->assertJsonPath('meta.sort', 'newest')->json('links.next');
        parse_str(parse_url($next, PHP_URL_QUERY), $query);
        $this->assertSame('newest', $query['sort']);

        foreach (array_slice($ids, 1) as $id) {
            $this->insertCopies($id, 3);
        }
        $this->getJson('/api/public/lists')->assertOk()->assertJsonPath('meta.sort', 'most_copied');
        // 1ページ目を新しい順で見ていた人の2ページ目は、新しい順の続き
        $this->getJson($next)->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $ids[20]);
    }

    /**
     * 退会した人のコピーの記録（D-203、利用者なし）を、まとめて作る。
     */
    private function insertCopies(int $publicListId, int $count): void
    {
        PublicListCopy::query()->insert(array_fill(0, $count, ['public_list_id' => $publicListId, 'user_id' => null, 'created_at' => now()]));
    }

    /**
     * 元のリストのない公開リストを、まとめて作る。
     */
    private function insertPublicLists(int $count, int $categoryId): void
    {
        PublicList::query()->insert(array_map(fn (int $number) => [
            'title' => '公開リスト'.$number,
            'category_id' => $categoryId,
            'published_at' => now(),
            'content_updated_at' => now(),
        ], range(1, $count)));
    }

    public function test_空の検索語と標準の前後空白は条件なしとして扱う(): void
    {
        $this->publish(PackingList::factory()->create());
        foreach (['', " \t\n\u{3000}\u{00A0}\u{200B}"] as $keyword) {
            $this->getJson($this->url(['keyword' => $keyword]))->assertOk()->assertJsonCount(1, 'data');
        }
    }

    public function test_キーワードは変換後にコードポイントで100文字まで許可する(): void
    {
        $keyword = str_repeat('😀', 100);
        $list = $this->publish(PackingList::factory()->create(['title' => $keyword]));
        $this->getJson($this->url(['keyword' => ' '.$keyword.' ']))->assertOk()->assertJsonPath('data.0.id', $this->publicId($list));
        $this->getJson($this->url(['keyword' => $keyword.'😀']))->assertUnprocessable()
            ->assertJsonPath('code', 'validation_error')->assertJsonPath('errors.keyword', ['キーワードは100文字以内で入力してください。']);
    }

    public function test_該当なしと範囲外のページも標準の空の一覧を返す(): void
    {
        $this->publish(PackingList::factory()->create());
        $this->getJson($this->url(['keyword' => '存在しない語']))->assertOk()->assertJsonCount(0, 'data');
        $this->getJson($this->url(['page' => '9007199254740991']))->assertOk()->assertJsonCount(0, 'data');
    }

    /**
     * @return array<string, array{array<string, mixed>, string}>
     */
    public static function invalidFilters(): array
    {
        $cases = ['keyword-array' => [['keyword' => ['旅行']], 'keyword']];
        foreach (['page', 'category_id'] as $field) {
            foreach (['', ' ', '0', '-1', '1.5', '01', '+1', '1e2', '9007199254740992', '999999999999999999999999', ['1']] as $index => $value) {
                $cases[$field.'-'.$index] = [[$field => $value], $field];
            }
        }
        $cases['unknown-category'] = [['category_id' => '999999'], 'category_id'];
        // V-25：並び順は newest・most_copied だけ。大文字・空・配列も拒否する
        foreach (['', ' ', 'popular', 'NEWEST', 'most-copied', ['most_copied']] as $index => $value) {
            $cases['sort-'.$index] = [['sort' => $value], 'sort'];
        }

        return $cases;
    }

    /**
     * @param  array<string, mixed>  $filters
     */
    #[DataProvider('invalidFilters')]
    public function test_不正なクエリを422と項目別の日本語で返す(array $filters, string $field): void
    {
        $message = match ($field) {
            'page' => 'ページ番号が正しくありません。',
            'category_id' => '有効なカテゴリーを選択してください。',
            'keyword' => 'キーワードを文字で入力してください。',
            'sort' => '並び順が正しくありません。',
        };
        $this->getJson($this->url($filters))->assertUnprocessable()
            ->assertJsonPath('code', 'validation_error')->assertJsonPath('errors.'.$field, [$message]);
    }

    /**
     * @param  array<string, mixed>  $filters
     */
    private function url(array $filters): string
    {
        return '/api/public/lists?'.http_build_query($filters);
    }
}
