<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\PackingListItem;
use App\Models\PublicList;
use App\Models\Tag;
use App\Models\User;
use App\Services\DailyCleanupService;
use App\Services\TagService;
use Database\Seeders\TagSeeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;

/**
 * D-82：公開リストのタグ（F-48、API-14〜16・73・81・94〜96、V-45・V-46）。
 */
class PublicListTagTest extends ListApiTestCase
{
    private const HOBBY = '趣味・スポーツ';

    /**
     * 公開リストを作り、タグを付ける（API-14 の操作なしの準備）。
     *
     * @param  list<string>  $tags
     */
    private function publishedWith(?User $user, string $category, array $tags, array $attributes = []): PackingList
    {
        $list = PackingList::factory()->for($user ?? User::factory())->create(['category_id' => $this->categoryId($category), ...$attributes]);
        PackingListItem::factory()->for($list)->create();
        $this->publish($list);
        DB::transaction(fn () => app(TagService::class)->sync($list->publicList()->firstOrFail(), $tags));

        return $list;
    }

    /**
     * @param  list<User>  $users
     * @param  list<string>  $tags
     */
    private function publishedByEach(array $users, string $category, array $tags): void
    {
        foreach ($users as $user) {
            $this->publishedWith($user, $category, $tags);
        }
    }

    /**
     * 人気タグの例：趣味・スポーツで、登山6人・ソロキャンプ5人・男の子5人・釣り4人・ひみつ4人（同じ人の3件は1人）、
     * お出かけで公園1人。
     *
     * @return list<User>
     */
    private function seedPopularTags(): array
    {
        $users = User::factory()->count(6)->create()->all();
        $this->publishedByEach(array_slice($users, 0, 5), self::HOBBY, ['ソロキャンプ', '男の子']);
        $this->publishedByEach($users, self::HOBBY, ['登山']);
        $this->publishedByEach(array_slice($users, 0, 4), self::HOBBY, ['釣り', 'ひみつ']);
        $this->publishedByEach([$users[0], $users[0]], self::HOBBY, ['ひみつ']);
        $this->publishedWith($users[0], 'お出かけ', ['公園']);

        return $users;
    }

    /**
     * 別の利用者に切り替えて送る（前の利用者のログイン状態を残さない）。
     */
    private function signedIn(User $user): static
    {
        $this->app['auth']->forgetGuards();

        return $this->actingAsUser($user);
    }

    private function getAs(User $user, string $uri): TestResponse
    {
        return $this->signedIn($user)->getJson($uri);
    }

    public function test_初期タグを145個入れ、繰り返しても重複せず、先に登録された書き方を残す(): void
    {
        $this->assertSame(145, Tag::where('is_initial', true)->count());
        $this->assertSame(45, Tag::whereNotNull('common_sort_order')->count());
        // 関連100個と、カテゴリーごとにおすすめに出す共通タグ（合わせて213個）
        $this->assertSame(313, DB::table('category_tags')->count());

        // 利用者が先に「きゃんぷ」と入れていたら、その書き方のまま初期タグにする
        Tag::where('normalized_name', Tag::normalize('キャンプ'))->update(['name' => 'きゃんぷ', 'is_initial' => false]);
        $this->seed(TagSeeder::class);

        $this->assertSame(145, Tag::count());
        $this->assertSame(313, DB::table('category_tags')->count());
        $camp = Tag::where('normalized_name', 'きゃんぷ')->firstOrFail();
        $this->assertSame('きゃんぷ', $camp->name);
        $this->assertTrue($camp->is_initial);
    }

    public function test_全角半角・大小・ひらがなカタカナをまとめ、漢字とかなは分ける(): void
    {
        foreach (['キャンプ', 'ｷｬﾝﾌﾟ', 'きゃんぷ'] as $name) {
            $this->assertSame('きゃんぷ', Tag::normalize($name));
        }
        $this->assertSame('bbq', Tag::normalize('ＢＢＱ'));
        $this->assertSame('camp', Tag::normalize('Ｃａｍｐ'));
        $this->assertSame('ゔぃーがん', Tag::normalize('ｳﾞｨｰｶﾞﾝ'));
        $this->assertSame('ゔぃーがん', Tag::normalize('ヴィーガン'));
        $this->assertSame('1泊2日', Tag::normalize('１泊２日'));
        $this->assertNotSame(Tag::normalize('一人旅'), Tag::normalize('ひとり旅'));
    }

    public function test_公開するときにタグを付け、同じタグは最初の1つにまとめて初期タグの書き方で出す(): void
    {
        $owner = User::factory()->create();
        $list = PackingList::factory()->for($owner)->create(['category_id' => $this->categoryId(self::HOBBY)]);
        PackingListItem::factory()->for($list)->create();

        $this->signedIn($owner)->postJson("/api/lists/{$list->id}/public-content", [
            'tags' => [' ソロキャンプ ', 'きゃんぷ', 'キャンプ', 'ｿﾛｷｬﾝﾌﾟ', '男性'],
        ])->assertCreated()->assertJsonPath('data.tags', ['ソロキャンプ', 'キャンプ', '男性']);

        // 新しく作ったのは「ソロキャンプ」だけ（前後の空白は除く）
        $this->assertSame(146, Tag::count());
        $this->assertSame(['ソロキャンプ', 'キャンプ', '男性'], PublicList::findOrFail($this->publicId($list))->tags()->pluck('name')->all());

        // 送り直し（公開済み）は今ある公開内容を返し、タグも変えない
        $this->signedIn($owner)->postJson("/api/lists/{$list->id}/public-content", ['tags' => ['登山']])
            ->assertOk()->assertJsonPath('data.tags', ['ソロキャンプ', 'キャンプ', '男性']);

        // 公開内容の更新（API-73）ではタグを変えない
        $this->signedIn($owner)->putJson("/api/lists/{$list->id}/public-content")
            ->assertOk()->assertJsonPath('data.tags', ['ソロキャンプ', 'キャンプ', '男性']);

        // 一覧・詳細・自分の公開リストにも同じ順で出す
        $this->getJson('/api/public/lists')->assertOk()->assertJsonPath('data.0.tags', ['ソロキャンプ', 'キャンプ', '男性']);
        $this->getJson("/api/public/lists/{$this->publicId($list)}")->assertOk()->assertJsonPath('data.tags', ['ソロキャンプ', 'キャンプ', '男性']);
        $this->getAs($owner, '/api/me/public-lists')->assertOk()->assertJsonPath('data.0.tags', ['ソロキャンプ', 'キャンプ', '男性']);
    }

    public function test_候補に出ないタグと同じ文字なら、新しく作らずそのタグを使う(): void
    {
        // どの公開リストにも付いていない利用者のタグ（候補には出ない）
        $hidden = Tag::create(['name' => 'キャンプ飯', 'normalized_name' => Tag::normalize('キャンプ飯')]);
        $owner = User::factory()->create();
        $list = PackingList::factory()->for($owner)->create();
        PackingListItem::factory()->for($list)->create();

        $this->getAs($owner, '/api/tags?keyword='.urlencode('きゃんぷ飯'))->assertOk()
            ->assertJsonPath('data', ['tags' => [], 'exact_match' => false]);

        $this->signedIn($owner)->postJson("/api/lists/{$list->id}/public-content", ['tags' => ['きゃんぷ飯']])
            ->assertCreated()->assertJsonPath('data.tags', ['キャンプ飯']);
        $this->assertSame([$hidden->id], PublicList::findOrFail($this->publicId($list))->tags()->pluck('tags.id')->all());
    }

    public function test_タグの数・文字数・使えない文字・形の違反は422にして公開しない(): void
    {
        $owner = User::factory()->create();
        $list = PackingList::factory()->for($owner)->create();
        PackingListItem::factory()->for($list)->create();
        $invalid = 'タグの情報が正しくありません。もう一度選び直してください。';

        $cases = [
            [['tags' => ['a', 'b', 'c', 'd', 'e', 'f']], 'tags', 'タグは5個までです。'],
            [['tags' => null], 'tags', $invalid],
            [['tags' => 'キャンプ'], 'tags', $invalid],
            [['tags' => ['a' => 'キャンプ']], 'tags', $invalid],
            [['tags' => ['']], 'tags.0', 'タグを入力してください。'],
            [['tags' => [12]], 'tags.0', 'タグを文字で入力してください。'],
            [['tags' => [str_repeat('あ', 21)]], 'tags.0', 'タグは20文字以内で入力してください。'],
            [['tags' => ['ソロ キャンプ']], 'tags.0', 'タグに空白や「#」は使えません。'],
            [['tags' => ['ソロ　キャンプ']], 'tags.0', 'タグに空白や「#」は使えません。'],
            [['tags' => ["ソロ\nキャンプ"]], 'tags.0', 'タグに空白や「#」は使えません。'],
            [['tags' => ['#キャンプ']], 'tags.0', 'タグに空白や「#」は使えません。'],
            [['tags' => ['＃キャンプ']], 'tags.0', 'タグに空白や「#」は使えません。'],
            [['title' => '名前'], 'title', 'この項目は送信できません。'],
        ];
        foreach ($cases as [$body, $field, $message]) {
            $response = $this->signedIn($owner)->postJson("/api/lists/{$list->id}/public-content", $body)
                ->assertUnprocessable()->assertJsonPath('code', 'validation_error');
            // 配列の要素のキー（tags.0）は点を含むので、errors をそのまま読んで比べる
            $this->assertSame([$field => [$message]], $response->json('errors'));
        }

        // 20文字ちょうどは付けられる
        $this->signedIn($owner)->postJson("/api/lists/{$list->id}/public-content", ['tags' => [str_repeat('あ', 20)]])
            ->assertCreated()->assertJsonPath('data.tags', [str_repeat('あ', 20)]);
    }

    public function test_公開した後に本人がタグを置き換え、公開内容と日時は変えない(): void
    {
        $owner = User::factory()->create();
        $list = $this->publishedWith($owner, self::HOBBY, ['キャンプ', '登山']);
        $public = PublicList::findOrFail($this->publicId($list));
        $this->travel(1)->days();

        $this->signedIn($owner)->putJson("/api/me/public-lists/{$public->id}/tags", ['tags' => ['夏', 'ﾊﾞｰﾍﾞｷｭｰ', 'キャンプ']])
            ->assertOk()->assertJsonPath('data.id', $public->id)->assertJsonPath('data.tags', ['夏', 'バーベキュー', 'キャンプ']);
        $fresh = $public->fresh();
        $this->assertTrue($fresh->published_at->equalTo($public->published_at));
        $this->assertTrue($fresh->content_updated_at->equalTo($public->content_updated_at));

        $this->signedIn($owner)->putJson("/api/me/public-lists/{$public->id}/tags", ['tags' => []])
            ->assertOk()->assertJsonPath('data.tags', []);

        // 元のリストを削除した後でも変えられる（D-196）
        $list->forceDelete();
        $this->signedIn($owner)->putJson("/api/me/public-lists/{$public->id}/tags", ['tags' => ['登山']])
            ->assertOk()->assertJsonPath('data.tags', ['登山']);
    }

    public function test_タグの置き換えは本人の見られる公開リストだけで、形の違反は422(): void
    {
        $owner = User::factory()->create();
        $list = $this->publishedWith($owner, self::HOBBY, ['キャンプ']);
        $publicId = $this->publicId($list);
        $uri = "/api/me/public-lists/{$publicId}/tags";

        $this->signedIn(User::factory()->create())->putJson($uri, ['tags' => ['登山']])->assertNotFound();
        $this->signedIn($owner)->putJson($uri, [])->assertUnprocessable()
            ->assertJsonPath('errors.tags.0', 'タグの情報が正しくありません。もう一度選び直してください。');
        $this->signedIn($owner)->putJson($uri, ['tags' => ['登山'], 'show_display_name' => true])->assertUnprocessable()
            ->assertJsonPath('errors.show_display_name.0', 'この項目は送信できません。');
        $this->signedIn(User::factory()->unverified()->create())->putJson($uri, ['tags' => []])
            ->assertForbidden()->assertJsonPath('code', 'email_not_verified');

        // 運営が非公開にした（D-48）公開リストは見られないので404
        $list->forceFill(['moderated_at' => now()])->save();
        $this->signedIn($owner)->putJson($uri, ['tags' => ['登山']])->assertNotFound();
        $this->assertSame(['キャンプ'], PublicList::findOrFail($publicId)->tags()->pluck('name')->all());
    }

    public function test_人気タグは同じカテゴリーで5人以上が使うタグで、同じ人・退会・削除・運営の非公開は数えない(): void
    {
        $users = User::factory()->count(5)->create()->all();
        // 4人＋同じ人のもう1件、退会した人の1件、削除した公開リスト、運営が非公開にしたリストは数えない
        $this->publishedByEach(array_slice($users, 0, 4), self::HOBBY, ['ひみつ']);
        $this->publishedWith($users[0], self::HOBBY, ['ひみつ']);
        $retired = $this->publishedWith(null, self::HOBBY, ['ひみつ']);
        PublicList::whereKey($this->publicId($retired))->update(['user_id' => null, 'packing_list_id' => null]);
        PublicList::findOrFail($this->publicId($this->publishedWith(User::factory()->create(), self::HOBBY, ['ひみつ'])))->delete();
        $this->publishedWith(User::factory()->create(), self::HOBBY, ['ひみつ'], ['moderated_at' => now()]);
        // ほかのカテゴリーの人も数えない
        $this->publishedWith(User::factory()->create(), 'お出かけ', ['ひみつ']);
        $uri = '/api/tags/suggestions?category_id='.$this->categoryId(self::HOBBY);

        $this->assertNotContains('ひみつ', $this->getAs($users[0], $uri)->assertOk()->json('data.category'));

        $this->publishedWith($users[4], self::HOBBY, ['ひみつ']);
        $this->assertSame('ひみつ', $this->getAs($users[0], $uri)->assertOk()->json('data.category.0'));
    }

    public function test_タグを選択のおすすめは、関連と共通に分け、共通タグはカテゴリー用の表を件数で切らずに出す(): void
    {
        $users = $this->seedPopularTags();

        // 人気（人数の多い順）→ 関連する初期タグ。共通の初期タグ（男の子）は共通タグにだけ出す。
        // 共通タグは、人気 → このカテゴリー用の共通タグだけ（共通タグ全体の順では埋めない）。20件を超えても切らない
        $this->getAs($users[0], '/api/tags/suggestions?category_id='.$this->categoryId(self::HOBBY))->assertOk()
            ->assertExactJson(['data' => [
                'category' => ['登山', 'ソロキャンプ', 'キャンプ', 'バーベキュー', '釣り', 'ジム', 'ゴルフ', 'スキー', 'スノーボード', 'ライブ', 'フェス', '推し活', '習い事'],
                'common' => [
                    '男の子',
                    '男性', '女性', '大人', '子連れ', '家族', '子ども', '小学生', 'ペット',
                    '日帰り', '1泊2日', '2泊3日',
                    '車', '電車', '自転車',
                    '春', '夏', '秋', '冬',
                    '雨の日', '暑さ対策', '寒さ対策',
                ],
            ]]);

        // 人気はカテゴリーごと。まだ使われていない初期タグも出す
        $this->getAs($users[0], '/api/tags/suggestions?category_id='.$this->categoryId('防災・避難'))->assertOk()
            ->assertExactJson(['data' => [
                'category' => ['非常持ち出し袋', '備蓄', '地震', '台風', '大雨', '停電', '断水', '避難所'],
                'common' => [
                    '男性', '女性', '家族', '子ども', '赤ちゃん', '新生児', '乳児', '幼児', '小学生', '妊婦', '高齢者', 'ペット',
                    '長期滞在',
                    '車',
                    '春', '夏', '秋', '冬',
                    '雨の日', '暑さ対策', '寒さ対策',
                ],
            ]]);
    }

    public function test_イベント・行事のおすすめを表の順に出し、関連の初期タグのないその他は人気タグだけを関連に出す(): void
    {
        $user = User::factory()->create();

        // D-267：イベント・行事は関連17個と共通14個。その他から移したお誕生日・クリスマス・お正月もここに出す
        $this->getAs($user, '/api/tags/suggestions?category_id='.$this->categoryId('イベント・行事'))->assertOk()
            ->assertExactJson(['data' => [
                'category' => [
                    'お誕生日', 'ホームパーティー',
                    'お正月', '節分', 'ひな祭り', 'こどもの日', '七夕', 'ハロウィン', 'クリスマス',
                    '母の日', '父の日', '敬老の日',
                    'お宮参り', 'お食い初め', '七五三',
                    '忘年会', '新年会',
                ],
                'common' => ['男の子', '女の子', '大人', '家族', '子ども', '赤ちゃん', '乳児', '幼児', '小学生', '高齢者', '春', '夏', '秋', '冬'],
            ]]);

        // 受験は保育園・学校へ移した（習い事の趣味・スポーツは上のテストで確かめる）
        $this->assertSame(['入園準備', '入学準備', '受験', '遠足'], array_slice(
            $this->getAs($user, '/api/tags/suggestions?category_id='.$this->categoryId('保育園・学校'))->json('data.category'), 4, 4,
        ));

        // その他は関連の初期タグを持たない（画面は切り替えを出さずに共通タグだけを出す）。共通タグの表は今のまま
        $other = '/api/tags/suggestions?category_id='.$this->categoryId('その他');
        $this->getAs($user, $other)->assertOk()
            ->assertExactJson(['data' => [
                'category' => [],
                'common' => [
                    '男性', '女性', '大人', '家族', '子ども', '赤ちゃん', '幼児', '小学生', '中学生', '高校生', '大学生', '妊婦', '高齢者', 'ペット',
                    '車', '電車',
                    '春', '夏', '秋', '冬',
                ],
            ]]);

        // 利用者が作ったタグも、ほかのカテゴリーと同じく5人以上が使えば人気タグとして関連に出す
        $users = User::factory()->count(5)->create()->all();
        $this->publishedByEach($users, 'その他', ['引っ越し']);
        $this->publishedByEach(array_slice($users, 0, 4), 'その他', ['大掃除']);
        $this->assertSame(['引っ越し'], $this->getAs($user, $other)->json('data.category'));
    }

    public function test_初期タグから外したタグは、付いている公開リストを残して利用者のタグと同じ扱いにする(): void
    {
        // D-267：前の TagSeeder で入っていた「引っ越し」「新生活」が、初期タグとして残っている状態
        foreach (['引っ越し', '新生活'] as $name) {
            Tag::create(['name' => $name, 'normalized_name' => Tag::normalize($name), 'is_initial' => true]);
        }
        $list = $this->publishedWith(null, 'その他', ['引っ越し']);

        $this->seed(TagSeeder::class);

        $this->assertFalse(Tag::where('name', '引っ越し')->firstOrFail()->is_initial);
        $this->getJson("/api/public/lists/{$this->publicId($list)}")->assertOk()->assertJsonPath('data.tags', ['引っ越し']);
        // 入力の候補には、一般公開中のリストで使われている分だけ出る
        $this->getAs(User::factory()->create(), '/api/tags?keyword='.urlencode('引っ越し'))->assertOk()
            ->assertExactJson(['data' => ['tags' => ['引っ越し'], 'exact_match' => true]]);
        $this->getAs(User::factory()->create(), '/api/tags?keyword='.urlencode('新生活'))->assertOk()
            ->assertExactJson(['data' => ['tags' => [], 'exact_match' => false]]);

        // 毎日の整理で、どの公開リストにも付いていないものだけが消える
        app(DailyCleanupService::class)->run();
        $this->assertTrue(Tag::where('name', '引っ越し')->exists());
        $this->assertFalse(Tag::where('name', '新生活')->exists());
    }

    public function test_人数が同じ人気タグは先に登録されたタグを先に出す(): void
    {
        $users = User::factory()->count(5)->create()->all();
        $this->publishedByEach($users, self::HOBBY, ['ぼっちキャンプ']);
        $this->publishedByEach($users, self::HOBBY, ['ソロキャンプ']);

        $this->assertSame(['ぼっちキャンプ', 'ソロキャンプ', 'キャンプ'], array_slice(
            $this->getAs($users[0], '/api/tags/suggestions?category_id='.$this->categoryId(self::HOBBY))->json('data.category'), 0, 3,
        ));
    }

    public function test_おすすめはログインとメール認証と有効なカテゴリーが要る(): void
    {
        $this->getJson('/api/tags/suggestions?category_id=1')->assertUnauthorized();
        $this->getJson('/api/tags?keyword=a')->assertUnauthorized();
        $this->getAs(User::factory()->unverified()->create(), '/api/tags/suggestions?category_id=1')->assertForbidden();

        $user = User::factory()->create();
        foreach (['', '?category_id=', '?category_id=999', '?category_id=01', '?category_id[]=1'] as $query) {
            $this->getAs($user, '/api/tags/suggestions'.$query)->assertUnprocessable()
                ->assertJsonPath('errors.category_id.0', '有効なカテゴリーを選択してください。');
        }
    }

    public function test_入力の候補は初期タグと一般公開中のリストのタグから、同じ→始まる→人数の順に10件まで(): void
    {
        $user = User::factory()->create();
        $users = User::factory()->count(2)->create()->all();
        $this->publishedByEach($users, '通院・入院', ['入院バッグ']);
        $this->publishedWith($users[0], '通院・入院', ['手術入院']);
        // 使われていない利用者のタグと、運営が非公開にしたリストだけのタグは出さない
        Tag::create(['name' => '入院セット', 'normalized_name' => Tag::normalize('入院セット')]);
        $this->publishedWith($users[0], '通院・入院', ['入院準備'], ['moderated_at' => now()]);

        $this->getAs($user, '/api/tags?keyword='.urlencode('入'))->assertOk()->assertExactJson(['data' => [
            'tags' => ['入院バッグ', '入園準備', '入学準備', '入院', '手術入院'],
            'exact_match' => false,
        ]]);
        // 同じタグを先頭に出し、exact_match で「＋ 追加」を出さないことを伝える。漢字とかなは別のタグ
        $this->getAs($user, '/api/tags?keyword='.urlencode('にゅういん'))->assertOk()
            ->assertJsonPath('data', ['tags' => [], 'exact_match' => false]);
        $this->getAs($user, '/api/tags?keyword='.urlencode('入院'))->assertOk()
            ->assertJsonPath('data', ['tags' => ['入院', '入院バッグ', '手術入院'], 'exact_match' => true]);

        // 10件まで。「児童館」は入れた文字で始まるので先頭
        $this->publishedWith($users[0], '保育園・学校', ['児童館']);
        $this->getAs($user, '/api/tags?keyword='.urlencode('児'))->assertOk()->assertJsonPath('data.tags', [
            '児童館', '新生児', '乳児', '幼児', '0歳児', '1歳児', '2歳児', '3歳児', '4歳児', '5歳児',
        ]);

        // %・_ はワイルドカードにしない
        $this->getAs($user, '/api/tags?keyword=%25')->assertOk()->assertJsonPath('data.tags', []);
        $this->getAs($user, '/api/tags')->assertUnprocessable()->assertJsonPath('errors.keyword.0', 'タグを入力してください。');
        $this->getAs($user, '/api/tags?keyword='.str_repeat('a', 21))->assertUnprocessable()
            ->assertJsonPath('errors.keyword.0', 'タグは20文字以内で入力してください。');
    }

    public function test_入力の候補はひらがなでもカタカナのタグを同じタグとして出す(): void
    {
        $this->getAs(User::factory()->create(), '/api/tags?keyword='.urlencode('きゃんぷ'))->assertOk()
            ->assertJsonPath('data', ['tags' => ['キャンプ'], 'exact_match' => true]);
    }

    public function test_公開リスト一覧のおすすめは使われているタグだけで、カテゴリーを選ぶとその中で数える(): void
    {
        $this->seedPopularTags();

        // 人気（人数の多い順、同じなら先に登録されたタグ）→ 関連する初期タグ。ひみつ（4人）は人気でないので出さない
        $this->getJson('/api/public/lists?category_id='.$this->categoryId(self::HOBBY))->assertOk()
            ->assertJsonPath('meta.suggested_tags', ['登山', '男の子', 'ソロキャンプ', '釣り']);
        // 選んでいないときは全体で数え、人気タグの後は使っている人の多い初期タグ
        $this->getJson('/api/public/lists')->assertOk()
            ->assertJsonPath('meta.suggested_tags', ['登山', '男の子', 'ソロキャンプ', '釣り', '公園']);
        $this->getJson('/api/public/lists?category_id='.$this->categoryId('防災・避難'))->assertOk()
            ->assertJsonPath('meta.suggested_tags', []);
    }

    public function test_公開リスト一覧のおすすめは8件まで（タグを選択の20件とは別）(): void
    {
        $user = User::factory()->create();
        $this->publishedWith($user, self::HOBBY, ['キャンプ', 'バーベキュー', '登山', '釣り', 'ジム']);
        $this->publishedWith($user, self::HOBBY, ['ゴルフ', 'スキー', 'スノーボード', 'ライブ', 'フェス']);

        $this->getJson('/api/public/lists?category_id='.$this->categoryId(self::HOBBY))->assertOk()
            ->assertJsonPath('meta.suggested_tags', ['キャンプ', 'バーベキュー', '登山', '釣り', 'ジム', 'ゴルフ', 'スキー', 'スノーボード']);
    }

    public function test_公開リスト一覧はタグで絞り込み、キーワードはリスト名かタグ名で探す(): void
    {
        $camp = $this->publishedWith(null, self::HOBBY, ['キャンプ', '夏'], ['title' => '週末']);
        $solo = $this->publishedWith(null, self::HOBBY, ['ソロキャンプ'], ['title' => 'ひとりで']);
        $titled = $this->publishedWith(null, 'お出かけ', [], ['title' => 'キャンプの日']);
        $this->publishedWith(null, 'お出かけ', ['公園'], ['title' => '冬の支度']);

        $ids = fn (string $query) => array_column($this->getJson('/api/public/lists'.$query)->assertOk()->json('data'), 'id');

        $this->assertSame([$this->publicId($camp)], $ids('?tag='.urlencode('きゃんぷ')));
        $this->assertSame([$this->publicId($titled), $this->publicId($solo), $this->publicId($camp)], $ids('?keyword='.urlencode('キャンプ')));
        $this->assertSame([$this->publicId($solo), $this->publicId($camp)], $ids('?keyword='.urlencode('キャンプ').'&category_id='.$this->categoryId(self::HOBBY)));
        $this->assertSame([$this->publicId($camp)], $ids('?keyword='.urlencode('週末').'&tag='.urlencode('夏')));
        $this->assertSame([], $ids('?tag='.urlencode('ないタグ')));

        // ページ移動のURLにもタグを付ける
        $this->assertStringContainsString('tag='.urlencode('きゃんぷ'), $this->getJson('/api/public/lists?tag='.urlencode('きゃんぷ'))->json('links.first'));
        $this->getJson('/api/public/lists?tag='.str_repeat('a', 21))->assertUnprocessable()
            ->assertJsonPath('errors.tag.0', 'タグは20文字以内で入力してください。');
    }

    public function test_毎日の整理で、だれも使わなくなった利用者のタグだけを消す(): void
    {
        $this->publishedWith(null, self::HOBBY, ['ソロキャンプ']);
        $deletedList = $this->publishedWith(null, self::HOBBY, ['ぼっちキャンプ']);
        PublicList::findOrFail($this->publicId($deletedList))->delete();
        Tag::create(['name' => '入院セット', 'normalized_name' => Tag::normalize('入院セット')]);

        $this->assertSame(2, app(DailyCleanupService::class)->run()['tags']);

        $this->assertTrue(Tag::where('name', 'ソロキャンプ')->exists());
        $this->assertFalse(Tag::whereIn('name', ['ぼっちキャンプ', '入院セット'])->exists());
        // 初期タグは使われていなくても残す
        $this->assertSame(145, Tag::where('is_initial', true)->count());
    }

    public function test_運営は管理コマンドで利用者のタグを消し、初期タグは消さない(): void
    {
        $first = $this->publishedWith(null, self::HOBBY, ['ソロキャンプ', 'キャンプ']);
        $this->publishedWith(null, self::HOBBY, ['ソロキャンプ']);

        $this->artisan('tags:delete', ['tag' => 'ｿﾛｷｬﾝﾌﾟ'])
            ->expectsOutput('タグ「ソロキャンプ」を削除し、公開リスト2件から外しました。')->assertSuccessful();
        $this->assertFalse(Tag::where('name', 'ソロキャンプ')->exists());
        $this->assertSame(['キャンプ'], PublicList::findOrFail($this->publicId($first))->tags()->pluck('name')->all());

        $this->artisan('tags:delete', ['tag' => 'きゃんぷ'])
            ->expectsOutput('「キャンプ」は初期タグです。消すときは TagSeeder から外してください。')->assertFailed();
        $this->artisan('tags:delete', ['tag' => 'ないタグ'])->expectsOutput('タグが見つかりません。')->assertFailed();
        $this->assertTrue(Tag::where('name', 'キャンプ')->exists());
    }
}
