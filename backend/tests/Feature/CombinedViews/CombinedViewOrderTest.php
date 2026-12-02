<?php

namespace Tests\Feature\CombinedViews;

use App\Models\CombinedView;
use App\Models\PackingList;
use App\Models\User;
use Tests\Feature\Lists\ListApiTestCase;

/**
 * API-65 の並び順と、API-79 まとめ表示のカードの並び順を変える・API-80 手動で並べた順を保存する
 * （F-41、SC-05、D-171・V-39・V-40）。決まりはリスト一覧の並び順（D-170）と同じで、リスト一覧とは別に選ぶ。
 */
class CombinedViewOrderTest extends ListApiTestCase
{
    private User $user;

    /** @var list<int> */
    private array $listIds;

    private CombinedView $a;

    private CombinedView $b;

    private CombinedView $c;

    protected function setUp(): void
    {
        parent::setUp();

        $this->user = User::factory()->create();
        $this->listIds = PackingList::factory()->for($this->user)->count(2)->create()->pluck('id')->all();
        // 作った順は a → b → c、更新が新しい順は b → c → a
        $this->a = $this->createView('a', now()->subDays(3), now()->subDays(3));
        $this->b = $this->createView('b', now()->subDays(2), now()->subHour());
        $this->c = $this->createView('c', now()->subDay(), now()->subDay());
    }

    /**
     * テストでは同じアプリで続けて送るので、前の送信で読んだ本人（並び順を含む）を使い回さないよう読み直させる。
     */
    protected function actingAsUser(User $user): static
    {
        $this->app['auth']->forgetGuards();

        return parent::actingAsUser($user);
    }

    private function createView(string $name, mixed $createdAt = null, mixed $updatedAt = null, ?User $user = null): CombinedView
    {
        $owner = $user ?? $this->user;
        $listIds = $user ? PackingList::factory()->for($user)->count(2)->create()->pluck('id')->all() : $this->listIds;
        $view = $owner->combinedViews()->create(['name' => $name]);
        $view->lists()->attach([$listIds[0] => ['sort_order' => 0], $listIds[1] => ['sort_order' => 1]]);
        if ($createdAt) {
            $view->forceFill(['created_at' => $createdAt, 'updated_at' => $updatedAt])->save();
        }

        return $view;
    }

    /**
     * @return list<int>
     */
    private function indexIds(?User $user = null): array
    {
        $response = $this->actingAsUser($user ?? $this->user)->getJson('/api/combined-views')->assertOk();

        return array_column($response->json('data'), 'id');
    }

    private function changeSort(string $sort, ?User $user = null): void
    {
        $this->actingAsUser($user ?? $this->user)
            ->putJson('/api/me/combined-view-sort', ['combined_view_sort' => $sort])
            ->assertNoContent();
    }

    /**
     * @param  list<CombinedView>  $views
     */
    private function reorder(array $views): void
    {
        $this->actingAsUser($this->user)
            ->putJson('/api/me/combined-view-order', [
                'combined_view_ids' => array_map(fn (CombinedView $view) => $view->id, $views),
            ])
            ->assertNoContent();
    }

    /**
     * @return array<int, string>
     */
    private function updatedAts(): array
    {
        return CombinedView::orderBy('id')->pluck('updated_at', 'id')->map->toJSON()->all();
    }

    public function test_更新日・作成日の新しい順と古い順を選べ、選んだ並び順を覚えて返す(): void
    {
        $this->assertSame([$this->b->id, $this->c->id, $this->a->id], $this->indexIds());
        $this->actingAsUser($this->user)->getJson('/api/combined-views')->assertJsonPath('meta.combined_view_sort', 'updated_newest');

        $cases = [
            'updated_oldest' => [$this->a, $this->c, $this->b],
            'created_newest' => [$this->c, $this->b, $this->a],
            'created_oldest' => [$this->a, $this->b, $this->c],
            'updated_newest' => [$this->b, $this->c, $this->a],
        ];
        foreach ($cases as $sort => $expected) {
            $this->changeSort($sort);

            $this->assertSame(array_map(fn (CombinedView $view) => $view->id, $expected), $this->indexIds(), $sort);
            $this->actingAsUser($this->user)->getJson('/api/combined-views')->assertJsonPath('meta.combined_view_sort', $sort);
            $this->assertSame($sort, $this->user->fresh()->combined_view_sort->value);
        }
    }

    public function test_一覧は作成日時と手動の位置も返す(): void
    {
        $data = $this->actingAsUser($this->user)->getJson('/api/combined-views')->assertOk()->json('data.0');

        $this->assertSame($this->b->fresh()->created_at->toJSON(), $data['created_at']);
        $this->assertNull($data['sort_order']);
    }

    public function test_同じ日時なら、新しい順は後から作ったものを先に・古い順は先に作ったものを先に出す(): void
    {
        $same = $this->createView('same', $this->a->created_at, $this->a->updated_at);

        $this->assertSame([$this->b->id, $this->c->id, $same->id, $this->a->id], $this->indexIds());
        $this->changeSort('created_oldest');
        $this->assertSame([$this->a->id, $same->id, $this->b->id, $this->c->id], $this->indexIds());
    }

    public function test_リスト一覧の並び順とは別に選ぶ(): void
    {
        $this->changeSort('created_oldest');
        $this->assertSame('updated_newest', $this->user->fresh()->list_sort->value);

        $this->actingAsUser($this->user)->putJson('/api/me/list-sort', ['list_sort' => 'custom'])->assertNoContent();
        $this->assertSame('created_oldest', $this->user->fresh()->combined_view_sort->value);
        $this->actingAsUser($this->user)->getJson('/api/lists')->assertJsonPath('meta.list_sort', 'custom');
        $this->actingAsUser($this->user)->getJson('/api/combined-views')->assertJsonPath('meta.combined_view_sort', 'created_oldest');
    }

    public function test_初めて手動で並べ替えにすると、それまでの並びのまま始まる(): void
    {
        $this->changeSort('created_oldest');
        $this->changeSort('custom');

        $this->assertSame([$this->a->id, $this->b->id, $this->c->id], $this->indexIds());
        $response = $this->actingAsUser($this->user)->getJson('/api/combined-views');
        $this->assertSame([0, 1, 2], array_column($response->json('data'), 'sort_order'));
        $response->assertJsonPath('meta.combined_view_sort', 'custom');
    }

    public function test_並べ替えた順で返し、まとめ表示の更新日時は変えない(): void
    {
        $this->changeSort('custom');
        $before = $this->updatedAts();

        $this->reorder([$this->c, $this->a, $this->b]);

        $this->assertSame([$this->c->id, $this->a->id, $this->b->id], $this->indexIds());
        $this->assertSame($before, $this->updatedAts());
    }

    public function test_手動では、新しく作ったまとめ表示を一番上に出し、編集しても位置は変えない(): void
    {
        $this->changeSort('custom');
        $this->reorder([$this->c, $this->a, $this->b]);

        // API-66 で作る
        $created = $this->actingAsUser($this->user)
            ->postJson('/api/combined-views', ['name' => '新しい', 'list_ids' => $this->listIds])
            ->assertCreated()
            ->assertJsonPath('data.sort_order', null)
            ->json('data.id');
        $this->assertSame([$created, $this->c->id, $this->a->id, $this->b->id], $this->indexIds());

        // API-68 で一番下の b を編集しても、位置は変わらない（更新日は新しくなる）。作った時刻と同じ秒にしない
        $this->travel(1)->minutes();
        $this->actingAsUser($this->user)
            ->patchJson("/api/combined-views/{$this->b->id}", ['name' => 'bを直した'])
            ->assertOk()
            ->assertJsonPath('data.sort_order', 2);
        $this->assertSame([$created, $this->c->id, $this->a->id, $this->b->id], $this->indexIds());

        // 更新日の順では、今までどおり編集したものが一番上に来る（D-24）
        $this->changeSort('updated_newest');
        $this->assertSame($this->b->id, $this->indexIds()[0]);
    }

    public function test_ほかの並び順の間に増えたまとめ表示は、手動に戻したとき一番上に入る(): void
    {
        $this->changeSort('custom');
        $this->reorder([$this->c, $this->a, $this->b]);
        $this->changeSort('created_oldest');
        $d = $this->createView('d', now()->subDays(5), now()->subDays(5));
        $e = $this->createView('e');

        $this->changeSort('custom');

        // 増えたものは、それまでの並び（作成日が古い順）で上に入り、前に並べた順は残る
        $this->assertSame([$d->id, $e->id, $this->c->id, $this->a->id, $this->b->id], $this->indexIds());
    }

    public function test_同じ並び順をもう一度選んでも、並べた順は変わらない(): void
    {
        $this->changeSort('custom');
        $this->reorder([$this->c, $this->a, $this->b]);
        $d = $this->createView('d');

        $this->changeSort('custom');

        $this->assertSame([$d->id, $this->c->id, $this->a->id, $this->b->id], $this->indexIds());
        $this->assertNull($d->fresh()->sort_order);
    }

    public function test_ほかの人のもの・もうないものは外して保存し、送らなかったものは並べていない扱いになる(): void
    {
        $this->changeSort('custom');
        $other = User::factory()->create();
        $others = $this->createView('ほかの人', user: $other);
        $others->forceFill(['sort_order' => 4])->save();

        $this->actingAsUser($this->user)
            ->putJson('/api/me/combined-view-order', ['combined_view_ids' => [$others->id, $this->a->id, 999999, $this->b->id]])
            ->assertNoContent();

        $this->assertSame([$this->c->id, $this->a->id, $this->b->id], $this->indexIds());
        $this->assertSame(
            [$this->a->id => 0, $this->b->id => 1, $this->c->id => null],
            CombinedView::where('user_id', $this->user->id)->orderBy('id')->pluck('sort_order', 'id')->all(),
        );
        // ほかの人のまとめ表示の位置は変えない
        $this->assertSame(4, $others->fresh()->sort_order);
    }

    public function test_まとめ表示を削除すると、残りは並べた順のまま(): void
    {
        $this->changeSort('custom');
        $this->reorder([$this->c, $this->a, $this->b]);

        $this->actingAsUser($this->user)->deleteJson("/api/combined-views/{$this->a->id}")->assertNoContent();

        $this->assertSame([$this->c->id, $this->b->id], $this->indexIds());
    }

    public function test_並び順は5つの値だけを受け付ける(): void
    {
        $invalid = [
            [],
            ['combined_view_sort' => null],
            ['combined_view_sort' => ''],
            ['combined_view_sort' => '   '],
            ['combined_view_sort' => 'UPDATED_NEWEST'],
            ['combined_view_sort' => 'newest'],
            ['combined_view_sort' => 1],
            ['combined_view_sort' => ['custom']],
        ];
        foreach ($invalid as $body) {
            $this->actingAsUser($this->user)->putJson('/api/me/combined-view-sort', $body)
                ->assertUnprocessable()
                ->assertJsonPath('code', 'validation_error')
                ->assertJsonPath('errors.combined_view_sort.0', '並び順が正しくありません。');
        }

        // 前後の空白は標準で削る（C-01）
        $this->actingAsUser($this->user)->putJson('/api/me/combined-view-sort', ['combined_view_sort' => ' custom '])->assertNoContent();
        $this->assertSame('custom', $this->user->fresh()->combined_view_sort->value);
    }

    public function test_並び順のほかの項目は受け取らない(): void
    {
        $this->actingAsUser($this->user)
            ->putJson('/api/me/combined-view-sort', ['combined_view_sort' => 'custom', 'list_sort' => 'custom'])
            ->assertUnprocessable()
            ->assertJsonPath('errors.list_sort.0', 'この項目は送信できません。');

        $this->assertSame('updated_newest', $this->user->fresh()->combined_view_sort->value);
        $this->assertSame('updated_newest', $this->user->fresh()->list_sort->value);
    }

    public function test_並べた順の形が違うときは何も変えない(): void
    {
        $this->changeSort('custom');
        $message = '並べ替えの情報が正しくありません。読み直してください。';
        $invalid = [
            [[], 'combined_view_ids'],
            [['combined_view_ids' => null], 'combined_view_ids'],
            [['combined_view_ids' => 'abc'], 'combined_view_ids'],
            [['combined_view_ids' => ['x' => 1]], 'combined_view_ids'],
            [['combined_view_ids' => range(1, CombinedView::MAX_PER_USER + 1)], 'combined_view_ids'],
            [['combined_view_ids' => [$this->a->id, (string) $this->b->id]], 'combined_view_ids.1'],
            [['combined_view_ids' => [$this->a->id, 1.5]], 'combined_view_ids.1'],
            [['combined_view_ids' => [$this->a->id, 0]], 'combined_view_ids.1'],
            [['combined_view_ids' => [$this->a->id, $this->a->id]], 'combined_view_ids.0'],
        ];
        foreach ($invalid as [$body, $field]) {
            $errors = $this->actingAsUser($this->user)->putJson('/api/me/combined-view-order', $body)
                ->assertUnprocessable()
                ->assertJsonPath('code', 'validation_error')
                ->json('errors');
            // 配列の要素の誤りは「combined_view_ids.1」のように点を含む項目名で返るので、点で辿らずに読む
            $this->assertSame($message, $errors[$field][0] ?? null, json_encode($body));
        }
        $this->actingAsUser($this->user)
            ->putJson('/api/me/combined-view-order', ['combined_view_ids' => [$this->c->id], 'list_ids' => []])
            ->assertUnprocessable()
            ->assertJsonPath('errors.list_ids.0', 'この項目は送信できません。');

        // 切り替えたときの順（更新が新しい順）のまま
        $this->assertSame([$this->b->id, $this->c->id, $this->a->id], $this->indexIds());
    }

    public function test_まとめ表示がない人は空の順番を送れる(): void
    {
        $empty = User::factory()->create();

        $this->actingAsUser($empty)->putJson('/api/me/combined-view-order', ['combined_view_ids' => []])->assertNoContent();
        $this->actingAsUser($empty)->putJson('/api/me/combined-view-sort', ['combined_view_sort' => 'custom'])->assertNoContent();
    }

    public function test_ログインしていなければ401、メール未認証なら403(): void
    {
        $this->putJson('/api/me/combined-view-sort', ['combined_view_sort' => 'custom'])->assertUnauthorized();
        $this->putJson('/api/me/combined-view-order', ['combined_view_ids' => []])->assertUnauthorized();

        $unverified = User::factory()->unverified()->create();
        $this->actingAsUser($unverified)->putJson('/api/me/combined-view-sort', ['combined_view_sort' => 'custom'])
            ->assertForbidden()->assertJsonPath('code', 'email_not_verified');
        $this->actingAsUser($unverified)->putJson('/api/me/combined-view-order', ['combined_view_ids' => []])
            ->assertForbidden()->assertJsonPath('code', 'email_not_verified');
    }
}
