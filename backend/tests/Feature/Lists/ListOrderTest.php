<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\PackingListMember;
use App\Models\PackingListSortOrder;
use App\Models\User;

/**
 * API-05 の並び順と、API-77 並び順を変える・API-78 自分で並べた順を保存する（F-41、SC-05、D-170・V-37・V-38）。
 */
class ListOrderTest extends ListApiTestCase
{
    private User $user;

    private PackingList $a;

    private PackingList $b;

    private PackingList $c;

    protected function setUp(): void
    {
        parent::setUp();

        $this->user = User::factory()->create();
        // 作った順は a → b → c、更新が新しい順は b → c → a
        $this->a = PackingList::factory()->for($this->user)->create([
            'created_at' => now()->subDays(3),
            'updated_at' => now()->subDays(3),
        ]);
        $this->b = PackingList::factory()->for($this->user)->create([
            'created_at' => now()->subDays(2),
            'updated_at' => now()->subHour(),
        ]);
        $this->c = PackingList::factory()->for($this->user)->create([
            'created_at' => now()->subDay(),
            'updated_at' => now()->subDay(),
        ]);
    }

    /**
     * テストでは同じアプリで続けて送るので、前の送信で読んだ本人（並び順を含む）を使い回さないよう読み直させる。
     */
    protected function actingAsUser(User $user): static
    {
        $this->app['auth']->forgetGuards();

        return parent::actingAsUser($user);
    }

    /**
     * @return list<int>
     */
    private function indexIds(?User $user = null): array
    {
        $response = $this->actingAsUser($user ?? $this->user)->getJson('/api/lists')->assertOk();

        return array_column($response->json('data'), 'id');
    }

    private function changeSort(string $sort, ?User $user = null): void
    {
        $this->actingAsUser($user ?? $this->user)
            ->putJson('/api/me/list-sort', ['list_sort' => $sort])
            ->assertNoContent();
    }

    private function addMember(User $user, PackingList $list): PackingListMember
    {
        return $list->members()->create(['user_id' => $user->id]);
    }

    public function test_更新日・作成日の新しい順と古い順を選べ、選んだ並び順を覚えて返す(): void
    {
        $this->assertSame([$this->b->id, $this->c->id, $this->a->id], $this->indexIds());

        $cases = [
            'updated_oldest' => [$this->a, $this->c, $this->b],
            'created_newest' => [$this->c, $this->b, $this->a],
            'created_oldest' => [$this->a, $this->b, $this->c],
            'updated_newest' => [$this->b, $this->c, $this->a],
        ];
        foreach ($cases as $sort => $expected) {
            $this->changeSort($sort);

            $this->assertSame(array_map(fn (PackingList $list) => $list->id, $expected), $this->indexIds(), $sort);
            $this->actingAsUser($this->user)->getJson('/api/lists')->assertJsonPath('meta.list_sort', $sort);
            $this->assertSame($sort, $this->user->fresh()->list_sort->value);
        }
    }

    public function test_同じ日時なら、新しい順は後から作ったリストを先に・古い順は先に作ったリストを先に出す(): void
    {
        $same = PackingList::factory()->for($this->user)->create([
            'created_at' => $this->a->created_at,
            'updated_at' => $this->a->updated_at,
        ]);

        $this->assertSame([$this->b->id, $this->c->id, $same->id, $this->a->id], $this->indexIds());
        $this->changeSort('created_oldest');
        $this->assertSame([$this->a->id, $same->id, $this->b->id, $this->c->id], $this->indexIds());
    }

    public function test_初めて自分で並べた順にすると、それまでの並びのまま始まる(): void
    {
        $this->changeSort('created_oldest');
        $this->changeSort('custom');

        $this->assertSame([$this->a->id, $this->b->id, $this->c->id], $this->indexIds());
        $response = $this->actingAsUser($this->user)->getJson('/api/lists');
        $this->assertSame([0, 1, 2], array_column($response->json('data'), 'sort_order'));
        $response->assertJsonPath('meta.list_sort', 'custom');
    }

    public function test_並べ替えた順で返し、リストの更新日時は変えない(): void
    {
        $this->changeSort('custom');
        $before = PackingList::orderBy('id')->pluck('updated_at', 'id')->map->toJSON()->all();

        $this->actingAsUser($this->user)
            ->putJson('/api/me/list-order', ['list_ids' => [$this->c->id, $this->a->id, $this->b->id]])
            ->assertNoContent();

        $this->assertSame([$this->c->id, $this->a->id, $this->b->id], $this->indexIds());
        $this->assertSame($before, PackingList::orderBy('id')->pluck('updated_at', 'id')->map->toJSON()->all());
    }

    public function test_自分で並べた順では、まだ並べていないリストを一番上に更新が新しい順で出す(): void
    {
        $this->changeSort('custom');
        $this->actingAsUser($this->user)
            ->putJson('/api/me/list-order', ['list_ids' => [$this->c->id, $this->a->id, $this->b->id]])
            ->assertNoContent();

        // 新しく作ったリストと、共同編集で参加したリスト（更新は古い）
        $created = PackingList::factory()->for($this->user)->create();
        $joined = PackingList::factory()->create(['updated_at' => now()->subWeek()]);
        $this->addMember($this->user, $joined);

        $this->assertSame([$created->id, $joined->id, $this->c->id, $this->a->id, $this->b->id], $this->indexIds());
    }

    public function test_ほかの並び順の間に増えたリストは、自分で並べた順に戻したとき一番上に入る(): void
    {
        $this->changeSort('custom');
        $this->actingAsUser($this->user)
            ->putJson('/api/me/list-order', ['list_ids' => [$this->c->id, $this->a->id, $this->b->id]])
            ->assertNoContent();
        $this->changeSort('created_oldest');
        $d = PackingList::factory()->for($this->user)->create(['created_at' => now()->subDays(5)]);
        $e = PackingList::factory()->for($this->user)->create();

        $this->changeSort('custom');

        // 増えたリストは、それまでの並び（作成日が古い順）で上に入り、前に並べた順は残る
        $this->assertSame([$d->id, $e->id, $this->c->id, $this->a->id, $this->b->id], $this->indexIds());
    }

    public function test_同じ並び順をもう一度選んでも、並べた順は変わらない(): void
    {
        $this->changeSort('custom');
        $this->actingAsUser($this->user)
            ->putJson('/api/me/list-order', ['list_ids' => [$this->c->id, $this->a->id, $this->b->id]])
            ->assertNoContent();
        $d = PackingList::factory()->for($this->user)->create();

        $this->changeSort('custom');

        $this->assertSame([$d->id, $this->c->id, $this->a->id, $this->b->id], $this->indexIds());
        $this->assertNull(PackingListSortOrder::where('packing_list_id', $d->id)->first());
    }

    public function test_共同編集のリストの並び順は人ごとで、ほかのメンバーの一覧は変えない(): void
    {
        $member = User::factory()->create();
        $this->addMember($member, $this->a);
        $this->addMember($member, $this->b);
        $own = PackingList::factory()->for($member)->create(['updated_at' => now()->subDays(10)]);

        $this->changeSort('custom', $member);
        $this->actingAsUser($member)
            ->putJson('/api/me/list-order', ['list_ids' => [$own->id, $this->a->id, $this->b->id]])
            ->assertNoContent();

        $this->assertSame([$own->id, $this->a->id, $this->b->id], $this->indexIds($member));
        // 所有者は今までどおり更新が新しい順で、位置も持たない
        $this->assertSame([$this->b->id, $this->c->id, $this->a->id], $this->indexIds());
        $this->assertSame(0, PackingListSortOrder::where('user_id', $this->user->id)->count());
    }

    public function test_見られないリストは外して保存し、送らなかったリストは並べていない扱いになる(): void
    {
        $this->changeSort('custom');
        $others = PackingList::factory()->create();

        $this->actingAsUser($this->user)
            ->putJson('/api/me/list-order', ['list_ids' => [$others->id, $this->a->id, 999999, $this->b->id]])
            ->assertNoContent();

        $this->assertSame([$this->c->id, $this->a->id, $this->b->id], $this->indexIds());
        $this->assertSame(
            [$this->a->id => 0, $this->b->id => 1],
            PackingListSortOrder::where('user_id', $this->user->id)->pluck('sort_order', 'packing_list_id')->all(),
        );
    }

    public function test_共同編集から抜けた・外されたリストの位置は消え、もう一度参加すると一番上に出る(): void
    {
        $owner = User::factory()->create();
        $shared = PackingList::factory()->for($owner)->create(['updated_at' => now()->subWeek()]);
        $this->addMember($this->user, $shared);
        $this->changeSort('custom');
        $this->actingAsUser($this->user)
            ->putJson('/api/me/list-order', ['list_ids' => [$this->a->id, $this->b->id, $this->c->id, $shared->id]])
            ->assertNoContent();

        // API-60：自分で抜ける。D-260：元に戻せる間は位置を残し、次の日の0時の整理で消す
        $this->actingAsUser($this->user)->deleteJson("/api/lists/{$shared->id}/membership")->assertNoContent();
        $this->assertSame([$this->a->id, $this->b->id, $this->c->id], $this->indexIds());
        $this->assertNotNull(PackingListSortOrder::where('packing_list_id', $shared->id)->first());
        $this->purgeTrash();
        $this->assertNull(PackingListSortOrder::where('packing_list_id', $shared->id)->first());

        // もう一度参加して、API-59 で外される
        $member = $this->addMember($this->user, $shared);
        $this->assertSame([$shared->id, $this->a->id, $this->b->id, $this->c->id], $this->indexIds());
        $this->actingAsUser($this->user)
            ->putJson('/api/me/list-order', ['list_ids' => [$this->a->id, $shared->id, $this->b->id, $this->c->id]])
            ->assertNoContent();
        $this->actingAsUser($owner)->deleteJson("/api/lists/{$shared->id}/members/{$member->id}")->assertNoContent();

        $this->assertNull(PackingListSortOrder::where('packing_list_id', $shared->id)->first());
        $this->assertSame([$this->a->id, $this->b->id, $this->c->id], $this->indexIds());
    }

    public function test_リストを削除すると位置も消える(): void
    {
        $this->changeSort('custom');

        $this->actingAsUser($this->user)->deleteJson("/api/lists/{$this->b->id}")->assertNoContent();
        // D-260：元に戻せる間は位置を残し、次の日の0時の整理でリストと一緒に消える
        $this->assertSame([$this->c->id, $this->a->id], $this->indexIds());
        $this->purgeTrash();

        // 切り替えたときの順（更新が新しい順の b → c → a）から b が消える
        $this->assertSame([$this->c->id, $this->a->id], PackingListSortOrder::where('user_id', $this->user->id)
            ->orderBy('sort_order')->pluck('packing_list_id')->all());
    }

    public function test_並び順は5つの値だけを受け付ける(): void
    {
        $invalid = [
            [],
            ['list_sort' => null],
            ['list_sort' => ''],
            ['list_sort' => '   '],
            ['list_sort' => 'UPDATED_NEWEST'],
            ['list_sort' => 'newest'],
            ['list_sort' => 1],
            ['list_sort' => ['custom']],
        ];
        foreach ($invalid as $body) {
            $this->actingAsUser($this->user)->putJson('/api/me/list-sort', $body)
                ->assertUnprocessable()
                ->assertJsonPath('code', 'validation_error')
                ->assertJsonPath('errors.list_sort.0', '並び順が正しくありません。');
        }

        // 前後の空白は標準で削る（C-01）
        $this->actingAsUser($this->user)->putJson('/api/me/list-sort', ['list_sort' => ' custom '])->assertNoContent();
        $this->assertSame('custom', $this->user->fresh()->list_sort->value);
    }

    public function test_並び順のほかの項目は受け取らない(): void
    {
        $this->actingAsUser($this->user)
            ->putJson('/api/me/list-sort', ['list_sort' => 'custom', 'user_id' => 1])
            ->assertUnprocessable()
            ->assertJsonPath('errors.user_id.0', 'この項目は送信できません。');

        $this->assertSame('updated_newest', $this->user->fresh()->list_sort->value);
    }

    public function test_並べた順の形が違うときは何も変えない(): void
    {
        $this->changeSort('custom');
        $message = '並べ替えの情報が正しくありません。読み直してください。';
        $invalid = [
            [[], 'list_ids'],
            [['list_ids' => null], 'list_ids'],
            [['list_ids' => 'abc'], 'list_ids'],
            [['list_ids' => ['x' => 1]], 'list_ids'],
            [['list_ids' => range(1, PackingListSortOrder::MAX_LISTS + 1)], 'list_ids'],
            [['list_ids' => [$this->a->id, (string) $this->b->id]], 'list_ids.1'],
            [['list_ids' => [$this->a->id, 1.5]], 'list_ids.1'],
            [['list_ids' => [$this->a->id, 0]], 'list_ids.1'],
            [['list_ids' => [$this->a->id, $this->a->id]], 'list_ids.0'],
        ];
        foreach ($invalid as [$body, $field]) {
            $errors = $this->actingAsUser($this->user)->putJson('/api/me/list-order', $body)
                ->assertUnprocessable()
                ->assertJsonPath('code', 'validation_error')
                ->json('errors');
            // 配列の要素の誤りは「list_ids.1」のように点を含む項目名で返るので、点で辿らずに読む
            $this->assertSame($message, $errors[$field][0] ?? null, json_encode($body));
        }
        $this->actingAsUser($this->user)
            ->putJson('/api/me/list-order', ['list_ids' => [$this->c->id], 'list_sort' => 'custom'])
            ->assertUnprocessable()
            ->assertJsonPath('errors.list_sort.0', 'この項目は送信できません。');

        // 切り替えたときの順（更新が新しい順）のまま
        $this->assertSame([$this->b->id, $this->c->id, $this->a->id], $this->indexIds());
    }

    public function test_リストがない人は空の順番を送れる(): void
    {
        $empty = User::factory()->create();

        $this->actingAsUser($empty)->putJson('/api/me/list-order', ['list_ids' => []])->assertNoContent();
        $this->actingAsUser($empty)->putJson('/api/me/list-sort', ['list_sort' => 'custom'])->assertNoContent();
    }

    public function test_ログインしていなければ401、メール未認証なら403(): void
    {
        $this->putJson('/api/me/list-sort', ['list_sort' => 'custom'])->assertUnauthorized();
        $this->putJson('/api/me/list-order', ['list_ids' => []])->assertUnauthorized();

        $unverified = User::factory()->unverified()->create();
        $this->actingAsUser($unverified)->putJson('/api/me/list-sort', ['list_sort' => 'custom'])
            ->assertForbidden()->assertJsonPath('code', 'email_not_verified');
        $this->actingAsUser($unverified)->putJson('/api/me/list-order', ['list_ids' => []])
            ->assertForbidden()->assertJsonPath('code', 'email_not_verified');
    }
}
