<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use App\Models\User;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\Event;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;

/**
 * API-30 グループ整理の保存（F-19、V-13・V-14、D-56〜D-61、06_API一覧「グループ整理のAPI仕様」）。
 */
class UpdateGroupingTest extends ListApiTestCase
{
    private const RELOAD = 'リストの情報を読み直してください。';

    private const REORDER = '並べ替える項目の情報が正しくありません。リストを読み直してください。';

    private User $user;

    private PackingList $list;

    /** @var array<string, PackingListItem> */
    private array $items;

    protected function setUp(): void
    {
        parent::setUp();

        $this->user = User::factory()->create();
        $this->list = PackingList::factory()->for($this->user)->create([
            'grouping_revision' => 5,
            'updated_at' => now()->subDay(),
        ]);
        $this->items = [
            'A' => PackingListItem::factory()->for($this->list)->create(['name' => 'A', 'sort_order' => 1, 'is_checked' => true]),
            'B' => PackingListItem::factory()->for($this->list)->create(['name' => 'B', 'sort_order' => 2]),
            'C' => PackingListItem::factory()->for($this->list)->create(['name' => 'C', 'sort_order' => 3]),
        ];
    }

    /**
     * @param  array<string, mixed>  $body
     */
    private function save(array $body, ?PackingList $list = null): TestResponse
    {
        $list ??= $this->list;
        // V-29・D-122：グループのチェックの動きは必須。設定を確かめないテストでは「通常」で送る
        if (is_array($body['groups'] ?? null)) {
            $body['groups'] = array_map(
                fn ($group) => is_array($group) ? $group + ['check_mode' => 'normal'] : $group,
                $body['groups'],
            );
        }

        return $this->actingAsUser($this->user)->putJson("/api/lists/{$list->id}/grouping", $body);
    }

    /**
     * @param  array<string, string|null>  $groupKeys  持ち物の名前 → group_key
     * @return list<array{item_id: int, group_key: string|null}>
     */
    private function assignments(array $groupKeys): array
    {
        return array_map(
            fn (string $name) => ['item_id' => $this->items[$name]->id, 'group_key' => $groupKeys[$name] ?? null],
            array_keys($this->items),
        );
    }

    /**
     * @return list<int> 持ち物のIDを今の順番で
     */
    private function ids(): array
    {
        return array_values(array_map(fn (PackingListItem $item) => $item->id, $this->items));
    }

    public function test_新しいグループを作って分類し、最新の状態とkeyの対応を返す(): void
    {
        $response = $this->save([
            'base_revision' => 5,
            'groups' => [
                ['key' => 'g1', 'id' => null, 'name' => ' スーパー '],
                ['key' => 'g2', 'id' => null, 'name' => '薬局'],
            ],
            'assignments' => $this->assignments(['A' => 'g1', 'B' => 'g2', 'C' => null]),
        ]);

        $supermarket = PackingListGroup::where('name', 'スーパー')->sole();
        $pharmacy = PackingListGroup::where('name', '薬局')->sole();
        $response->assertOk()->assertExactJson([
            'data' => [
                'grouping_revision' => 6,
                'is_owner' => true,
                'member_count' => 0,
                'is_collaborative' => false,
                'category' => ['id' => $this->list->category->id, 'name' => $this->list->category->name],
                'groups' => [
                    ['id' => $supermarket->id, 'name' => 'スーパー', 'sort_order' => 0, 'check_mode' => 'normal', 'is_private' => false, 'is_hidden' => false],
                    ['id' => $pharmacy->id, 'name' => '薬局', 'sort_order' => 1, 'check_mode' => 'normal', 'is_private' => false, 'is_hidden' => false],
                ],
                'items' => [
                    ['id' => $this->items['A']->id, 'name' => 'A', 'memo' => null, 'group_id' => $supermarket->id, 'sort_order' => 1, 'is_checked' => true, 'is_hidden' => false, 'last_checked_at' => null, 'previous_checked_at' => null],
                    ['id' => $this->items['B']->id, 'name' => 'B', 'memo' => null, 'group_id' => $pharmacy->id, 'sort_order' => 2, 'is_checked' => false, 'is_hidden' => false, 'last_checked_at' => null, 'previous_checked_at' => null],
                    ['id' => $this->items['C']->id, 'name' => 'C', 'memo' => null, 'group_id' => null, 'sort_order' => 3, 'is_checked' => false, 'is_hidden' => false, 'last_checked_at' => null, 'previous_checked_at' => null],
                ],
                'group_key_map' => ['g1' => $supermarket->id, 'g2' => $pharmacy->id],
            ],
        ]);

        // D-24：分類を保存したリストは一覧の上に戻る
        $this->assertTrue($this->list->fresh()->updated_at->isAfter(now()->subMinute()));
    }

    public function test_名前の変更・順番の入れ替え・送らなかったグループの削除をまとめて行う(): void
    {
        $first = PackingListGroup::factory()->for($this->list)->create(['name' => '洗面', 'sort_order' => 0]);
        $second = PackingListGroup::factory()->for($this->list)->create(['name' => '服', 'sort_order' => 1]);
        $this->items['A']->forceFill(['group_id' => $first->id])->save();
        $this->items['B']->forceFill(['group_id' => $second->id])->save();
        // 削除済みの持ち物：消えるグループにいれば未分類へ、残るグループならそのまま。番号も変えない
        $deletedInFirst = PackingListItem::factory()->for($this->list)->create(['group_id' => $first->id, 'sort_order' => 9, 'deleted_at' => now()]);
        $deletedInSecond = PackingListItem::factory()->for($this->list)->create(['group_id' => $second->id, 'sort_order' => 8, 'deleted_at' => now()]);

        $this->save([
            'base_revision' => 5,
            'groups' => [
                ['key' => 'new', 'id' => null, 'name' => '靴'],
                ['key' => 'kept', 'id' => $second->id, 'name' => '着替え'],
            ],
            'assignments' => $this->assignments(['A' => null, 'B' => 'kept', 'C' => 'new']),
        ])->assertOk();

        $this->assertModelMissing($first);
        $this->assertSame(['name' => '着替え', 'sort_order' => 1], $second->fresh()->only(['name', 'sort_order']));
        $this->assertSame(0, PackingListGroup::where('name', '靴')->value('sort_order'));
        $this->assertNull($this->items['A']->fresh()->group_id);

        $deletedInFirst = PackingListItem::withTrashed()->find($deletedInFirst->id);
        $deletedInSecond = PackingListItem::withTrashed()->find($deletedInSecond->id);
        $this->assertNull($deletedInFirst->group_id);
        $this->assertSame($second->id, $deletedInSecond->group_id);
        // 分類の保存だけでは、削除済みの番号を空にしない
        $this->assertSame([9, 8], [$deletedInFirst->sort_order, $deletedInSecond->sort_order]);
    }

    public function test_何も変えずに保存しても、revisionも更新日時も変えない(): void
    {
        // 12_手動テスト 28-05
        $group = PackingListGroup::factory()->for($this->list)->create(['name' => '洗面', 'sort_order' => 0]);
        $this->items['A']->forceFill(['group_id' => $group->id])->save();
        $before = $this->list->fresh()->updated_at->toJSON();

        $this->save([
            'base_revision' => 5,
            'groups' => [['key' => 'g', 'id' => $group->id, 'name' => '洗面']],
            'assignments' => $this->assignments(['A' => 'g']),
        ])
            ->assertOk()
            ->assertJsonPath('data.grouping_revision', 5)
            ->assertJsonPath('data.group_key_map', ['g' => $group->id]);

        $this->assertSame($before, $this->list->fresh()->updated_at->toJSON());
    }

    public function test_項目の順番を送ると、所属と一緒に全体の順番を1から振り直す(): void
    {
        // D-180：グループ整理でも並べ替える。削除済みの番号は API-19 と同じく空にする（D-31）
        $group = PackingListGroup::factory()->for($this->list)->create(['name' => '洗面', 'sort_order' => 0]);
        $deleted = PackingListItem::factory()->for($this->list)->create(['sort_order' => 9, 'deleted_at' => now()]);

        $this->save([
            'base_revision' => 5,
            'groups' => [['key' => 'g', 'id' => $group->id, 'name' => '洗面']],
            'assignments' => $this->assignments(['C' => 'g', 'A' => 'g']),
            'item_ids' => [$this->items['C']->id, $this->items['A']->id, $this->items['B']->id],
        ])
            ->assertOk()
            ->assertJsonPath('data.grouping_revision', 6)
            ->assertJsonPath('data.items.*.name', ['C', 'A', 'B'])
            ->assertJsonPath('data.items.*.sort_order', [1, 2, 3])
            ->assertJsonPath('data.items.*.group_id', [$group->id, $group->id, null])
            // チェックは変えない（D-60）
            ->assertJsonPath('data.items.*.is_checked', [false, true, false]);

        $this->assertNull(PackingListItem::withTrashed()->find($deleted->id)->sort_order);
        $this->assertTrue($this->list->fresh()->updated_at->isAfter(now()->subMinute()));
    }

    public function test_順番だけを変えても保存し、今と同じ順番なら何も変えない(): void
    {
        $before = $this->list->fresh()->updated_at->toJSON();
        $body = ['base_revision' => 5, 'groups' => [], 'assignments' => $this->assignments([])];

        // 12_手動テスト 28-05：今と同じ順番を送っても、revision も更新日時も変えない
        $this->save([...$body, 'item_ids' => [$this->items['A']->id, $this->items['B']->id, $this->items['C']->id]])
            ->assertOk()
            ->assertJsonPath('data.grouping_revision', 5);
        $this->assertSame($before, $this->list->fresh()->updated_at->toJSON());

        $this->save([...$body, 'item_ids' => [$this->items['B']->id, $this->items['C']->id, $this->items['A']->id]])
            ->assertOk()
            ->assertJsonPath('data.grouping_revision', 6)
            ->assertJsonPath('data.items.*.name', ['B', 'C', 'A']);
    }

    public function test_グループを全部なくすと、持ち物は残って未分類になる(): void
    {
        // 12_手動テスト 28-04
        $group = PackingListGroup::factory()->for($this->list)->create();
        $this->items['A']->forceFill(['group_id' => $group->id])->save();

        $this->save(['base_revision' => 5, 'groups' => [], 'assignments' => $this->assignments([])])
            ->assertOk()
            ->assertJsonPath('data.groups', [])
            ->assertJsonPath('data.group_key_map', []);

        $this->assertSame(3, $this->list->items()->whereNull('group_id')->count());
    }

    public function test_大文字小文字や濁点が違う名前は、別のグループ名として使える(): void
    {
        // D-57：空白を削った後の完全一致で比べる。表記の自動統合はしない
        $this->save([
            'base_revision' => 5,
            'groups' => [
                ['key' => 'a', 'id' => null, 'name' => 'Super'],
                ['key' => 'b', 'id' => null, 'name' => 'super'],
                ['key' => 'c', 'id' => null, 'name' => 'はは'],
                ['key' => 'd', 'id' => null, 'name' => 'ぱぱ'],
            ],
            'assignments' => $this->assignments([]),
        ])->assertOk();

        $this->assertSame(4, $this->list->groups()->count());
    }

    public function test_別のリストなら同じグループ名を使える(): void
    {
        // 12_手動テスト 25-04
        $other = PackingList::factory()->for($this->user)->create();
        PackingListGroup::factory()->for($other)->create(['name' => 'スーパー']);

        $this->save([
            'base_revision' => 5,
            'groups' => [['key' => 'g', 'id' => null, 'name' => 'スーパー']],
            'assignments' => $this->assignments([]),
        ])->assertOk();
    }

    public function test_20グループまで保存でき、21グループは422(): void
    {
        $groups = fn (int $count) => array_map(
            fn (int $i) => ['key' => "g{$i}", 'id' => null, 'name' => "グループ{$i}"],
            range(1, $count),
        );

        $this->save(['base_revision' => 5, 'groups' => $groups(21), 'assignments' => $this->assignments([])])
            ->assertUnprocessable()
            ->assertJsonPath('errors.groups', [self::RELOAD]);

        $this->save(['base_revision' => 5, 'groups' => $groups(20), 'assignments' => $this->assignments([])])
            ->assertOk();
        $this->assertSame(20, $this->list->groups()->count());
    }

    public function test_古いrevisionなら409で、何も変えない(): void
    {
        $body = [
            'base_revision' => 5,
            'groups' => [['key' => 'g', 'id' => null, 'name' => 'スーパー']],
            'assignments' => $this->assignments(['A' => 'g']),
        ];
        $this->save($body)->assertOk();

        // 応答が届かずに同じ下書きを送り直しても、グループを重複して作らない（12_手動テスト 34-04）
        $this->save($body)
            ->assertStatus(409)
            ->assertExactJson(['message' => 'リストが変更されています。読み直してください。', 'code' => 'grouping_conflict']);

        $this->assertSame(1, $this->list->groups()->count());
        $this->assertSame(6, $this->list->fresh()->grouping_revision);
    }

    public function test_保存の途中で失敗したら、全部を元に戻す(): void
    {
        // C-05・12_手動テスト 34-02：一部だけ保存しない
        $pharmacy = PackingListGroup::factory()->for($this->list)->create(['name' => '薬局', 'sort_order' => 0]);
        $this->items['C']->forceFill(['group_id' => $pharmacy->id])->save();
        $before = $this->list->fresh()->updated_at->toJSON();

        // 最後の revision の更新で失敗させる。そこまでに、グループの削除・作成と持ち物の移動は済んでいる
        $groupsAtFailure = null;
        Event::listen('eloquent.updating: '.PackingList::class, function () use (&$groupsAtFailure) {
            $groupsAtFailure = $this->list->groups()->pluck('name')->all();
            throw new \RuntimeException('test grouping failure');
        });
        try {
            $this->save([
                'base_revision' => 5,
                'groups' => [['key' => 'g', 'id' => null, 'name' => 'スーパー']],
                'assignments' => $this->assignments(['A' => 'g']),
            ])->assertServerError()->assertJsonPath('code', 'server_error');
        } finally {
            Event::forget('eloquent.updating: '.PackingList::class);
        }

        $this->assertSame(['スーパー'], $groupsAtFailure);
        $this->assertSame(['薬局'], $this->list->groups()->pluck('name')->all());
        $this->assertNull($this->items['A']->fresh()->group_id);
        $this->assertSame($pharmacy->id, $this->items['C']->fresh()->group_id);
        $list = $this->list->fresh();
        $this->assertSame(5, $list->grouping_revision);
        $this->assertSame($before, $list->updated_at->toJSON());
    }

    public function test_足した項目を、送った所属と順番で作り、追加の回数に数える(): void
    {
        // D-183：グループ整理で足した項目。新しいグループ・今あるグループ・未分類のどれにも入れられる
        $bag = PackingListGroup::factory()->for($this->list)->create(['name' => 'かばん', 'sort_order' => 0, 'is_checked' => true]);
        $this->items['A']->forceFill(['group_id' => null])->save();

        $response = $this->save([
            'base_revision' => 5,
            'groups' => [
                ['key' => 'bag', 'id' => $bag->id, 'name' => 'かばん'],
                ['key' => 'new1', 'id' => null, 'name' => '洗面'],
            ],
            'assignments' => $this->assignments(['B' => 'new1']),
            'new_items' => [
                ['key' => 'n1', 'name' => ' 財布 ', 'group_key' => 'bag'],
                ['key' => 'n2', 'name' => '歯ブラシ', 'group_key' => 'new1'],
                ['key' => 'n3', 'name' => 'A', 'group_key' => null],
            ],
            'item_ids' => ['n1', $this->items['A']->id, 'n2', $this->items['B']->id, $this->items['C']->id, 'n3'],
        ])->assertOk();

        $wash = PackingListGroup::where('name', '洗面')->sole();
        $response
            ->assertJsonPath('data.grouping_revision', 6)
            // 同じ名前（A）も別の項目として足す（D-29）。名前の前後の空白は削る（D-92）
            ->assertJsonPath('data.items.*.name', ['財布', 'A', '歯ブラシ', 'B', 'C', 'A'])
            ->assertJsonPath('data.items.*.sort_order', [1, 2, 3, 4, 5, 6])
            ->assertJsonPath('data.items.*.group_id', [$bag->id, null, $wash->id, $wash->id, null, null])
            // 足した項目はチェックなし・メモなし。今ある項目のチェックは変えない（D-60）
            ->assertJsonPath('data.items.*.is_checked', [false, true, false, false, false, false])
            ->assertJsonPath('data.items.*.memo', [null, null, null, null, null, null]);

        // D-106：空のときにチェックしていたグループに項目が入ったら、その記録を外す
        $this->assertFalse($bag->fresh()->is_checked);
        // D-97：足した件数を、操作した本人の1時間の件数に数える
        $this->assertSame(3, $this->itemAdditions($this->user));
        $this->assertTrue($this->list->fresh()->updated_at->isAfter(now()->subMinute()));
    }

    public function test_項目を足すだけでも保存する(): void
    {
        $before = $this->list->fresh()->updated_at->toJSON();

        $this->save([
            'base_revision' => 5,
            'groups' => [],
            'assignments' => $this->assignments([]),
            'new_items' => [['key' => 'n1', 'name' => '傘', 'group_key' => null]],
            'item_ids' => [...$this->ids(), 'n1'],
        ])
            ->assertOk()
            ->assertJsonPath('data.grouping_revision', 6)
            ->assertJsonPath('data.items.*.name', ['A', 'B', 'C', '傘']);

        $this->assertNotSame($before, $this->list->fresh()->updated_at->toJSON());
    }

    public function test_共同編集のメンバーが足した項目は、そのメンバーの回数に数える(): void
    {
        // D-97・D-119：持ち物を足す回数は、リストの所有者ではなく操作した本人で数える
        $member = User::factory()->create();
        $this->list->members()->create(['user_id' => $member->id]);

        $this->actingAsUser($member)->putJson("/api/lists/{$this->list->id}/grouping", [
            'base_revision' => 5,
            'groups' => [],
            'assignments' => $this->assignments([]),
            'new_items' => [['key' => 'n1', 'name' => '傘', 'group_key' => null]],
            'item_ids' => [...$this->ids(), 'n1'],
        ])->assertOk();

        $this->assertSame(1, $this->itemAdditions($member));
        $this->assertSame(0, $this->itemAdditions($this->user));
    }

    public function test_足すと2000件を超えるときは422で何も変えず回数にも数えない(): void
    {
        // 削除していない項目は3件。1,996件足して1,999件にする
        $this->fillItems($this->list, 1996);
        $ids = $this->list->items()->orderBy('sort_order')->orderBy('id')->pluck('id')->all();
        $body = fn (int $adding) => [
            'base_revision' => 5,
            'groups' => [],
            'assignments' => array_map(fn (int $id) => ['item_id' => $id, 'group_key' => null], $ids),
            'new_items' => array_map(fn (int $i) => ['key' => "n{$i}", 'name' => "追加{$i}", 'group_key' => null], range(1, $adding)),
            'item_ids' => [...$ids, ...array_map(fn (int $i) => "n{$i}", range(1, $adding))],
        ];

        $this->save($body(2))
            ->assertUnprocessable()
            ->assertExactJson(['message' => '1つのリストに入れられる項目は2,000件までです。', 'code' => 'item_limit_reached']);
        $this->assertSame(1999, $this->list->items()->count());
        $this->assertSame(5, $this->list->fresh()->grouping_revision);
        $this->assertSame(0, $this->itemAdditions($this->user));

        // 2,000件までなら足せる
        $this->save($body(1))->assertOk();
        $this->assertSame(2000, $this->list->items()->count());
    }

    public function test_1時間の追加の回数を超えるときは429で何も変えない(): void
    {
        $this->useItemAdditions($this->user, 999);
        $body = fn (int $adding) => [
            'base_revision' => 5,
            'groups' => [],
            'assignments' => $this->assignments([]),
            'new_items' => array_map(fn (int $i) => ['key' => "n{$i}", 'name' => "追加{$i}", 'group_key' => null], range(1, $adding)),
            'item_ids' => [...$this->ids(), ...array_map(fn (int $i) => "n{$i}", range(1, $adding))],
        ];

        $this->save($body(2))
            ->assertTooManyRequests()
            ->assertJsonPath('code', 'too_many_requests')
            ->assertJsonStructure(['retry_after']);
        $this->assertSame(3, $this->list->items()->count());
        $this->assertSame(5, $this->list->fresh()->grouping_revision);
        $this->assertSame(999, $this->itemAdditions($this->user));

        $this->save($body(1))->assertOk();
        $this->assertSame(1000, $this->itemAdditions($this->user));
    }

    public function test_古いrevisionで項目を足したときは409で、回数にも数えない(): void
    {
        $this->list->forceFill(['grouping_revision' => 6])->save();

        $this->save([
            'base_revision' => 5,
            'groups' => [],
            'assignments' => $this->assignments([]),
            'new_items' => [['key' => 'n1', 'name' => '傘', 'group_key' => null]],
            'item_ids' => [...$this->ids(), 'n1'],
        ])->assertStatus(409)->assertJsonPath('code', 'grouping_conflict');

        $this->assertSame(3, $this->list->items()->count());
        $this->assertSame(0, $this->itemAdditions($this->user));
    }

    /**
     * D-186：消した項目は所属・順番に入れないので、その項目を除いた所属を作る。
     *
     * @param  array<string, string|null>  $groupKeys
     * @return list<array{item_id: int, group_key: string|null}>
     */
    private function assignmentsWithout(array $groupKeys, string ...$deleted): array
    {
        $deletedIds = array_map(fn (string $name) => $this->items[$name]->id, $deleted);

        return array_values(array_filter(
            $this->assignments($groupKeys),
            fn (array $assignment) => ! in_array($assignment['item_id'], $deletedIds, true),
        ));
    }

    public function test_消した項目を一時削除し、残りの所属と一緒に保存する(): void
    {
        // D-186：グループ整理で消した項目。SC-07 の削除と同じく一時削除にし（D-35）、消すだけでは残りの番号を詰めない（D-31）
        $group = PackingListGroup::factory()->for($this->list)->create(['name' => '洗面', 'sort_order' => 0]);
        $this->items['B']->forceFill(['group_id' => $group->id])->save();

        $this->save([
            'base_revision' => 5,
            'groups' => [['key' => 'g', 'id' => $group->id, 'name' => '洗面']],
            'assignments' => $this->assignmentsWithout(['C' => 'g'], 'B'),
            'deleted_item_ids' => [$this->items['B']->id],
            'item_ids' => [$this->items['A']->id, $this->items['C']->id],
        ])
            ->assertOk()
            ->assertJsonPath('data.grouping_revision', 6)
            ->assertJsonPath('data.items.*.name', ['A', 'C'])
            ->assertJsonPath('data.items.*.sort_order', [1, 3])
            ->assertJsonPath('data.items.*.group_id', [null, $group->id]);

        $deleted = PackingListItem::withTrashed()->find($this->items['B']->id);
        $this->assertTrue($deleted->trashed());
        // 所属・番号・チェックは消したときのまま（定期処理で完全に消す）
        $this->assertSame($group->id, $deleted->group_id);
        $this->assertSame(2, $deleted->sort_order);
        $this->assertTrue($this->list->fresh()->updated_at->isAfter(now()->subMinute()));
        // 消しても追加の回数は変わらない（D-97）
        $this->assertSame(0, $this->itemAdditions($this->user));
    }

    public function test_消して並べ替えたら、残りを1から振り直し、消した項目の番号を空にする(): void
    {
        $this->save([
            'base_revision' => 5,
            'groups' => [],
            'assignments' => $this->assignmentsWithout([], 'A'),
            'deleted_item_ids' => [$this->items['A']->id],
            'item_ids' => [$this->items['C']->id, $this->items['B']->id],
        ])
            ->assertOk()
            ->assertJsonPath('data.items.*.name', ['C', 'B'])
            ->assertJsonPath('data.items.*.sort_order', [1, 2]);

        $this->assertNull(PackingListItem::withTrashed()->find($this->items['A']->id)->sort_order);
    }

    public function test_項目を消すだけでも保存し、グループと一緒に消せる(): void
    {
        // 順番（item_ids）を送らなくても消せる。消した項目が入っていたグループを同じ保存で消すと、DB が未分類にする
        $group = PackingListGroup::factory()->for($this->list)->create(['name' => '洗面', 'sort_order' => 0]);
        $this->items['C']->forceFill(['group_id' => $group->id])->save();
        $before = $this->list->fresh()->updated_at->toJSON();

        $this->save([
            'base_revision' => 5,
            'groups' => [],
            'assignments' => $this->assignmentsWithout([], 'C'),
            'deleted_item_ids' => [$this->items['C']->id],
        ])
            ->assertOk()
            ->assertJsonPath('data.grouping_revision', 6)
            ->assertJsonPath('data.items.*.name', ['A', 'B']);

        $this->assertNotSame($before, $this->list->fresh()->updated_at->toJSON());
        $this->assertSame(0, $this->list->groups()->count());
        $deleted = PackingListItem::withTrashed()->find($this->items['C']->id);
        $this->assertTrue($deleted->trashed());
        $this->assertNull($deleted->group_id);
    }

    public function test_同じ保存で消す項目は、安全上限に数えない(): void
    {
        // D-97・D-186：削除していない項目が2,000件のリストでも、1件消せば1件足せる
        $this->fillItems($this->list, 1997);
        $ids = $this->list->items()->orderBy('sort_order')->orderBy('id')->pluck('id')->all();
        $body = fn (array $deleted) => [
            'base_revision' => 5,
            'groups' => [],
            'assignments' => array_values(array_map(
                fn (int $id) => ['item_id' => $id, 'group_key' => null],
                array_diff($ids, $deleted),
            )),
            'deleted_item_ids' => $deleted,
            'new_items' => [['key' => 'n1', 'name' => '傘', 'group_key' => null]],
            'item_ids' => [...array_values(array_diff($ids, $deleted)), 'n1'],
        ];

        $this->save($body([]))
            ->assertUnprocessable()
            ->assertJsonPath('code', 'item_limit_reached');
        $this->assertSame(2000, $this->list->items()->count());

        $this->save($body([$ids[0]]))->assertOk();
        $this->assertSame(2000, $this->list->items()->count());
        $this->assertSame(1, PackingListItem::onlyTrashed()->where('packing_list_id', $this->list->id)->count());
        $this->assertSame(1, $this->itemAdditions($this->user));
    }

    public function test_共同編集のメンバーも項目を消せる(): void
    {
        // D-119：中身の操作（editContents）なので、メンバーも消せる
        $member = User::factory()->create();
        $this->list->members()->create(['user_id' => $member->id]);

        $this->actingAsUser($member)->putJson("/api/lists/{$this->list->id}/grouping", [
            'base_revision' => 5,
            'groups' => [],
            'assignments' => $this->assignmentsWithout([], 'B'),
            'deleted_item_ids' => [$this->items['B']->id],
        ])->assertOk()->assertJsonPath('data.items.*.name', ['A', 'C']);

        $this->assertTrue(PackingListItem::withTrashed()->find($this->items['B']->id)->trashed());
    }

    public function test_古いrevisionで項目を消そうとしたら409で、何も消さない(): void
    {
        // 別の端末の変更で revision が進んでいたら上書きしない（共同編集では最新を取り込んでから送り直す、D-119）
        $this->list->forceFill(['grouping_revision' => 6])->save();

        $this->save([
            'base_revision' => 5,
            'groups' => [],
            'assignments' => $this->assignmentsWithout([], 'B'),
            'deleted_item_ids' => [$this->items['B']->id],
        ])->assertStatus(409)->assertJsonPath('code', 'grouping_conflict');

        $this->assertSame(3, $this->list->items()->count());
    }

    /**
     * @return array<string, array{\Closure(self): array<string, mixed>, string}>
     */
    public static function invalidBodies(): array
    {
        $group = fn (string $name) => [['key' => 'g', 'id' => null, 'name' => $name]];
        // D-183：足した項目と、それを入れた項目の順番
        $added = fn (self $t, mixed $name) => [
            'new_items' => [['key' => 'n1', 'name' => $name, 'group_key' => null]],
            'item_ids' => [...$t->ids(), 'n1'],
        ];

        return [
            'グループ名が空' => [fn (self $t) => ['groups' => $group('')], 'グループ名を入力してください。'],
            'グループ名が空白だけ' => [fn (self $t) => ['groups' => $group(" \u{3000}")], 'グループ名を入力してください。'],
            'グループ名が文字でない' => [fn (self $t) => ['groups' => [['key' => 'g', 'id' => null, 'name' => 1]]], 'グループ名を文字で入力してください。'],
            'グループ名が101文字' => [fn (self $t) => ['groups' => $group(str_repeat('あ', 101))], 'グループ名は100文字以内で入力してください。'],
            'グループ名の途中に改行' => [fn (self $t) => ['groups' => $group("スー\nパー")], 'グループ名は改行せずに入力してください。'],
            '予約名' => [fn (self $t) => ['groups' => $group('未分類')], 'このグループ名は使用できません。'],
            '空白付きの予約名' => [fn (self $t) => ['groups' => $group(' 未分類 ')], 'このグループ名は使用できません。'],
            '同じリストの同名' => [fn (self $t) => ['groups' => [['key' => 'a', 'id' => null, 'name' => 'スーパー'], ['key' => 'b', 'id' => null, 'name' => ' スーパー']]], '同じ名前のグループがあります。'],
            'keyの重複' => [fn (self $t) => ['groups' => [['key' => 'g', 'id' => null, 'name' => 'A'], ['key' => 'g', 'id' => null, 'name' => 'B']]], self::RELOAD],
            'keyに使えない文字' => [fn (self $t) => ['groups' => [['key' => 'g 1', 'id' => null, 'name' => 'A']]], self::RELOAD],
            'idがない' => [fn (self $t) => ['groups' => [['key' => 'g', 'name' => 'A']]], self::RELOAD],
            'ほかのリストのグループID' => [fn (self $t) => ['groups' => [['key' => 'g', 'id' => PackingListGroup::factory()->create()->id, 'name' => 'A']]], self::RELOAD],
            '存在しないグループID' => [fn (self $t) => ['groups' => [['key' => 'g', 'id' => 999999, 'name' => 'A']]], self::RELOAD],
            '所属が足りない' => [fn (self $t) => ['assignments' => array_slice($t->assignments([]), 0, 2)], self::RELOAD],
            '所属の重複' => [fn (self $t) => ['assignments' => [...$t->assignments([]), ['item_id' => $t->items['A']->id, 'group_key' => null]]], self::RELOAD],
            'ほかのリストの持ち物' => [fn (self $t) => ['assignments' => [...$t->assignments([]), ['item_id' => PackingListItem::factory()->create()->id, 'group_key' => null]]], self::RELOAD],
            '削除済みの持ち物' => [fn (self $t) => ['assignments' => [...$t->assignments([]), ['item_id' => PackingListItem::factory()->for($t->list)->create(['deleted_at' => now()])->id, 'group_key' => null]]], self::RELOAD],
            '知らないgroup_key' => [fn (self $t) => ['assignments' => $t->assignments(['A' => 'unknown'])], self::RELOAD],
            'revisionが文字列' => [fn (self $t) => ['base_revision' => '5'], 'リストの更新情報が正しくありません。読み直してください。'],
            // D-180・V-10：項目の順番は、送ったときは全有効持ち物を1回ずつ
            '順番が配列でない' => [fn (self $t) => ['item_ids' => null], self::REORDER],
            '順番が足りない' => [fn (self $t) => ['item_ids' => [$t->items['A']->id, $t->items['B']->id]], self::REORDER],
            '順番の重複' => [fn (self $t) => ['item_ids' => [$t->items['A']->id, $t->items['A']->id, $t->items['B']->id, $t->items['C']->id]], self::REORDER],
            '順番にほかのリストの持ち物' => [fn (self $t) => ['item_ids' => [...$t->ids(), PackingListItem::factory()->create()->id]], self::REORDER],
            '順番に削除済みの持ち物' => [fn (self $t) => ['item_ids' => [...$t->ids(), PackingListItem::factory()->for($t->list)->create(['deleted_at' => now()])->id]], self::REORDER],
            '順番のIDが文字列' => [fn (self $t) => ['item_ids' => array_map('strval', $t->ids())], self::REORDER],
            // D-183・V-08：足した項目の名前は追加（API-10）と同じ条件・文
            '足した項目名が空' => [fn (self $t) => $added($t, ''), '項目名を入力してください。'],
            '足した項目名が空白だけ' => [fn (self $t) => $added($t, " \u{3000}"), '項目名を入力してください。'],
            '足した項目名が文字でない' => [fn (self $t) => $added($t, 1), '項目名を文字で入力してください。'],
            '足した項目名が101文字' => [fn (self $t) => $added($t, str_repeat('あ', 101)), '項目名は100文字以内で入力してください。'],
            '足した項目名の途中に改行' => [fn (self $t) => $added($t, "歯\nブラシ"), '項目名は改行せずに入力してください。'],
            '足した項目が配列でない' => [fn (self $t) => ['new_items' => 'n1', 'item_ids' => $t->ids()], self::RELOAD],
            '足した項目のkeyの重複' => [fn (self $t) => ['new_items' => [['key' => 'n1', 'name' => 'X', 'group_key' => null], ['key' => 'n1', 'name' => 'Y', 'group_key' => null]], 'item_ids' => [...$t->ids(), 'n1']], self::RELOAD],
            '足した項目のkeyに使えない文字' => [fn (self $t) => ['new_items' => [['key' => 'n 1', 'name' => 'X', 'group_key' => null]], 'item_ids' => [...$t->ids(), 'n 1']], self::RELOAD],
            '足した項目の知らないgroup_key' => [fn (self $t) => ['new_items' => [['key' => 'n1', 'name' => 'X', 'group_key' => 'unknown']], 'item_ids' => [...$t->ids(), 'n1']], self::RELOAD],
            '足した項目のgroup_keyがない' => [fn (self $t) => ['new_items' => [['key' => 'n1', 'name' => 'X']], 'item_ids' => [...$t->ids(), 'n1']], self::RELOAD],
            '項目を足すのに順番がない' => [fn (self $t) => ['new_items' => [['key' => 'n1', 'name' => 'X', 'group_key' => null]]], self::REORDER],
            '順番に足した項目のkeyがない' => [fn (self $t) => ['new_items' => [['key' => 'n1', 'name' => 'X', 'group_key' => null]], 'item_ids' => $t->ids()], self::REORDER],
            '順番に知らないkey' => [fn (self $t) => ['item_ids' => [...$t->ids(), 'n1']], self::REORDER],
            '順番の足した項目のkeyの重複' => [fn (self $t) => ['new_items' => [['key' => 'n1', 'name' => 'X', 'group_key' => null]], 'item_ids' => [...$t->ids(), 'n1', 'n1']], self::REORDER],
            // D-186：消す項目は、このリストの削除していない項目のIDを重複なく。所属・順番には入れない
            '消す項目が配列でない' => [fn (self $t) => ['deleted_item_ids' => $t->items['A']->id], self::RELOAD],
            '消す項目のIDが文字列' => [fn (self $t) => ['assignments' => $t->assignmentsWithout([], 'A'), 'deleted_item_ids' => [(string) $t->items['A']->id]], self::RELOAD],
            '消す項目のIDが0' => [fn (self $t) => ['deleted_item_ids' => [0]], self::RELOAD],
            '消す項目の重複' => [fn (self $t) => ['assignments' => $t->assignmentsWithout([], 'A'), 'deleted_item_ids' => [$t->items['A']->id, $t->items['A']->id]], self::RELOAD],
            '消す項目がほかのリストの項目' => [fn (self $t) => ['deleted_item_ids' => [PackingListItem::factory()->create()->id]], self::RELOAD],
            '消す項目が削除済み' => [fn (self $t) => ['deleted_item_ids' => [PackingListItem::factory()->for($t->list)->create(['deleted_at' => now()])->id]], self::RELOAD],
            '消す項目が所属にもある' => [fn (self $t) => ['deleted_item_ids' => [$t->items['A']->id]], self::RELOAD],
            '消す項目が順番にもある' => [fn (self $t) => ['assignments' => $t->assignmentsWithout([], 'A'), 'deleted_item_ids' => [$t->items['A']->id], 'item_ids' => $t->ids()], self::REORDER],
        ];
    }

    /**
     * @param  \Closure(self): array<string, mixed>  $override
     */
    #[DataProvider('invalidBodies')]
    public function test_正しくなければ422で、何も変えない(\Closure $override, string $message): void
    {
        $response = $this->save([
            'base_revision' => 5,
            'groups' => [],
            'assignments' => $this->assignments([]),
            ...$override($this),
        ])->assertUnprocessable()->assertJsonPath('code', 'validation_error');

        // V-14：項目パスは groups.0.name・assignments など
        $this->assertContains($message, Arr::flatten($response->json('errors')));
        $this->assertSame(0, $this->list->groups()->count());
        $this->assertSame(5, $this->list->fresh()->grouping_revision);
        // D-183：足そうとした項目も作らず、追加の回数にも数えない
        $this->assertSame(3, $this->list->items()->count());
        $this->assertSame(0, $this->itemAdditions($this->user));
    }

    public function test_他人のリストは存在しないリストと同じ404(): void
    {
        $othersList = PackingList::factory()->create();

        foreach ([$othersList->id, 999999] as $id) {
            $this->actingAsUser($this->user)
                ->putJson("/api/lists/{$id}/grouping", ['base_revision' => 0, 'groups' => [], 'assignments' => []])
                ->assertNotFound()
                ->assertExactJson(['message' => 'ページが見つかりません。', 'code' => 'not_found']);
        }
    }

    public function test_メール未認証なら403、ログインしていなければ401(): void
    {
        $unverified = User::factory()->unverified()->create();
        $list = PackingList::factory()->for($unverified)->create();

        $this->actingAsUser($unverified)
            ->putJson("/api/lists/{$list->id}/grouping", ['base_revision' => 0, 'groups' => [], 'assignments' => []])
            ->assertForbidden()
            ->assertJsonPath('code', 'email_not_verified');

        $this->app['auth']->forgetGuards();
        $this->withoutToken()
            ->putJson("/api/lists/{$this->list->id}/grouping", ['base_revision' => 5, 'groups' => [], 'assignments' => []])
            ->assertUnauthorized()
            ->assertJsonPath('code', 'unauthenticated');
    }
}
