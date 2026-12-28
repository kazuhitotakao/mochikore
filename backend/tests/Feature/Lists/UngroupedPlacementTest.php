<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use App\Models\User;
use Illuminate\Support\Arr;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;

/**
 * D-295：未分類の項目を、グループの間・いちばん上にも置く（API-07・16・17・19・25・29・30・36・38・48・49・50・52・75・76、V-14・V-17・V-18）。
 */
class UngroupedPlacementTest extends ListApiTestCase
{
    private const REORDER = '並べ替える項目の情報が正しくありません。リストを読み直してください。';

    private const RELOAD = 'リストの情報を読み直してください。';

    private User $user;

    private PackingList $list;

    /** @var array<string, PackingListGroup> */
    private array $groups;

    /** @var array<string, PackingListItem> */
    private array $items;

    protected function setUp(): void
    {
        parent::setUp();

        $this->user = User::factory()->create();
        $this->list = PackingList::factory()->for($this->user)->create([
            'grouping_revision' => 2,
            'updated_at' => now()->subDay(),
        ]);
        foreach (['食品', '日用品', '薬局'] as $index => $name) {
            $this->groups[$name] = PackingListGroup::factory()->for($this->list)->create(['name' => $name, 'sort_order' => $index]);
        }
        foreach (['牛乳' => '食品', '洗剤' => '日用品', 'A' => null, 'B' => null, 'C' => null] as $name => $group) {
            $this->items[$name] = PackingListItem::factory()->for($this->list)->create([
                'name' => $name,
                'sort_order' => count($this->items ?? []) + 1,
                'group_id' => $group === null ? null : $this->groups[$group]->id,
            ]);
        }
    }

    // 置き場所を直接入れる（操作の準備）
    private function place(string $item, ?string $group): void
    {
        PackingListItem::whereKey($this->items[$item]->id)
            ->update(['above_group_id' => $group === null ? null : $this->groups[$group]->id]);
    }

    /**
     * 応答の項目とグループを、画面の上から下への順の文字にする。グループは「[名前:中の項目]」
     *
     * @param  array{groups: list<array<string, mixed>>, items: list<array<string, mixed>>}  $data
     */
    private function layoutOf(array $data): string
    {
        $names = fn (callable $matches) => array_column(array_filter($data['items'], $matches), 'name');
        $parts = [];
        foreach ($data['groups'] as $group) {
            array_push($parts, ...$names(fn ($item) => $item['above_group_id'] === $group['id']));
            $parts[] = '['.$group['name'].':'.implode(',', $names(fn ($item) => $item['group_id'] === $group['id'])).']';
        }
        array_push($parts, ...$names(fn ($item) => $item['group_id'] === null && $item['above_group_id'] === null));

        return implode(' ', $parts);
    }

    private function assertLayout(string $expected, ?PackingList $list = null): void
    {
        $data = $this->actingAsUser($this->user)->getJson('/api/lists/'.($list ?? $this->list)->id)->assertOk()->json('data');
        $this->assertSame($expected, $this->layoutOf($data));

        // 未分類の番号は、いつも画面の上から下への順にそろっている
        $loose = array_filter(explode(' ', $expected), fn (string $part) => $part !== '' && $part[0] !== '[');
        $this->assertSame(array_values($loose), array_column(array_filter($data['items'], fn ($item) => $item['group_id'] === null), 'name'));
    }

    /**
     * @param  list<string>  $names
     */
    private function reorder(array $names, ?array $move): TestResponse
    {
        return $this->actingAsUser($this->user)->patchJson("/api/lists/{$this->list->id}/items/order", array_filter([
            'item_ids' => array_map(fn (string $name) => $this->items[$name]->id, $names),
            'move' => $move,
        ]));
    }

    /**
     * @param  list<string>  $names
     * @param  array<string, string|null>|null  $placements  項目 → すぐ下のグループ
     */
    private function reorderGroups(array $names, ?array $placements = null): TestResponse
    {
        $body = ['group_ids' => array_map(fn (string $name) => $this->groups[$name]->id, $names)];
        if ($placements !== null) {
            $body['placements'] = array_map(fn (string $item) => [
                'item_id' => $this->items[$item]->id,
                'above_group_id' => $placements[$item] === null ? null : $this->groups[$placements[$item]]->id,
            ], array_keys($placements));
        }

        return $this->actingAsUser($this->user)->patchJson("/api/lists/{$this->list->id}/groups/order", $body);
    }

    /**
     * @param  list<string>  $groups  残すグループ（新しい順）
     * @param  array<string, mixed>  $extra
     */
    private function saveGrouping(array $groups, array $above, array $extra = []): TestResponse
    {
        return $this->actingAsUser($this->user)->putJson("/api/lists/{$this->list->id}/grouping", [
            'base_revision' => $this->list->fresh()->grouping_revision,
            'groups' => array_map(fn (string $name) => [
                'key' => $name === '新規' ? 'new1' : 'g'.$this->groups[$name]->id,
                'id' => $name === '新規' ? null : $this->groups[$name]->id,
                'name' => $name,
                'check_mode' => 'normal',
            ], $groups),
            'assignments' => $this->list->items()->get()->map(fn (PackingListItem $item) => [
                'item_id' => $item->id,
                'group_key' => $item->group_id === null || ! $this->keeps($groups, $item->group_id) ? null : 'g'.$item->group_id,
                ...(array_key_exists($item->name, $above) ? ['above_group_key' => $above[$item->name]] : []),
            ])->all(),
            ...$extra,
        ]);
    }

    private function keeps(array $groups, int $groupId): bool
    {
        return Arr::first($groups, fn (string $name) => isset($this->groups[$name]) && $this->groups[$name]->id === $groupId) !== null;
    }

    private function key(string $group): string
    {
        return 'g'.$this->groups[$group]->id;
    }

    // ---- 項目を動かす（API-19）

    public function test_未分類の項目を、いちばん上・グループの間・いちばん下に置ける(): void
    {
        $this->assertLayout('[食品:牛乳] [日用品:洗剤] [薬局:] A B C');

        $this->reorder(['C', '牛乳', '洗剤', 'A', 'B'], ['item_id' => $this->items['C']->id, 'group_id' => null, 'above_group_id' => $this->groups['食品']->id])->assertNoContent();
        $this->assertLayout('C [食品:牛乳] [日用品:洗剤] [薬局:] A B');

        $this->reorder(['C', '牛乳', '洗剤', 'B', 'A'], ['item_id' => $this->items['B']->id, 'group_id' => null, 'above_group_id' => $this->groups['日用品']->id])->assertNoContent();
        $this->assertLayout('C [食品:牛乳] B [日用品:洗剤] [薬局:] A');

        // above_group_id の省略・null はいちばん下
        $this->reorder(['牛乳', '洗剤', 'B', 'A', 'C'], ['item_id' => $this->items['C']->id, 'group_id' => null])->assertNoContent();
        $this->assertLayout('[食品:牛乳] B [日用品:洗剤] [薬局:] A C');
        $this->assertSame(5, $this->list->fresh()->grouping_revision);
    }

    public function test_グループの中から出して間に置き、グループへ入れたら置き場所は消える(): void
    {
        $this->reorder(['牛乳', '洗剤', 'A', 'B', 'C'], ['item_id' => $this->items['牛乳']->id, 'group_id' => null, 'above_group_id' => $this->groups['薬局']->id])->assertNoContent();
        $this->assertLayout('[食品:] [日用品:洗剤] 牛乳 [薬局:] A B C');

        $this->reorder(['牛乳', '洗剤', 'A', 'B', 'C'], ['item_id' => $this->items['牛乳']->id, 'group_id' => $this->groups['日用品']->id])->assertNoContent();
        $this->assertLayout('[食品:] [日用品:牛乳,洗剤] [薬局:] A B C');
        $this->assertNull($this->items['牛乳']->fresh()->above_group_id);
    }

    public function test_送られた順が画面の順と違っても、未分類の番号を上から下への順にそろえる(): void
    {
        // Cはいちばん上に置いたが、番号は最後のまま送られたとき
        $this->reorder(['牛乳', '洗剤', 'A', 'B', 'C'], ['item_id' => $this->items['C']->id, 'group_id' => null, 'above_group_id' => $this->groups['食品']->id])->assertNoContent();

        $this->assertLayout('C [食品:牛乳] [日用品:洗剤] [薬局:] A B');
        $this->assertSame([1, 2, 3, 4, 5], $this->list->items()->orderBy('sort_order')->pluck('sort_order')->all());
    }

    #[DataProvider('invalidMoves')]
    public function test_置き場所の情報が正しくなければ422で、何も変えない(\Closure $move): void
    {
        $other = PackingListGroup::factory()->for(PackingList::factory()->for($this->user))->create();
        $response = $this->reorder(['C', '牛乳', '洗剤', 'A', 'B'], $move->call($this, $other))
            ->assertUnprocessable()
            ->assertJsonPath('code', 'validation_error');

        $this->assertSame([self::REORDER], Arr::first($response->json('errors')));
        $this->assertLayout('[食品:牛乳] [日用品:洗剤] [薬局:] A B C');
        $this->assertSame(2, $this->list->fresh()->grouping_revision);
    }

    /**
     * @return array<string, array{\Closure}>
     */
    public static function invalidMoves(): array
    {
        return [
            'ほかのリストのグループ' => [fn ($other) => ['item_id' => $this->items['C']->id, 'group_id' => null, 'above_group_id' => $other->id]],
            'グループの中と上を同時に選ぶ' => [fn () => ['item_id' => $this->items['C']->id, 'group_id' => $this->groups['食品']->id, 'above_group_id' => $this->groups['食品']->id]],
            '文字のID' => [fn () => ['item_id' => $this->items['C']->id, 'group_id' => null, 'above_group_id' => (string) $this->groups['食品']->id]],
            '0' => [fn () => ['item_id' => $this->items['C']->id, 'group_id' => null, 'above_group_id' => 0]],
        ];
    }

    // ---- グループを動かす（API-36）

    public function test_グループが項目を越えたら、送られた置き場所に変える(): void
    {
        $this->place('A', '食品');
        $this->place('B', '日用品');

        // 薬局をいちばん上（Aの下）へ動かす
        $this->reorderGroups(['薬局', '食品', '日用品'], ['A' => '薬局'])->assertNoContent();
        $this->assertLayout('A [薬局:] [食品:牛乳] B [日用品:洗剤] C');

        // 日用品を、Aより上のいちばん上へ動かす。Bはその場に残る（最後のグループの下）
        $this->reorderGroups(['日用品', '薬局', '食品'], ['B' => null])->assertNoContent();
        $this->assertLayout('[日用品:洗剤] A [薬局:] [食品:牛乳] B C');
        $this->assertSame(4, $this->list->fresh()->grouping_revision);
    }

    public function test_置き場所を送らない旧画面では、項目はすぐ下のグループと一緒に動く(): void
    {
        $this->place('A', '食品');
        $this->place('B', '日用品');

        $this->reorderGroups(['日用品', '食品', '薬局'])->assertNoContent();

        $this->assertLayout('B [日用品:洗剤] A [食品:牛乳] [薬局:] C');
    }

    #[DataProvider('invalidPlacements')]
    public function test_グループの並べ替えの置き場所が正しくなければ422で、何も変えない(\Closure $placements): void
    {
        $other = PackingListItem::factory()->for(PackingList::factory()->for($this->user))->create();
        $response = $this->actingAsUser($this->user)->patchJson("/api/lists/{$this->list->id}/groups/order", [
            'group_ids' => [$this->groups['薬局']->id, $this->groups['食品']->id, $this->groups['日用品']->id],
            'placements' => $placements->call($this, $other),
        ])->assertUnprocessable()->assertJsonPath('code', 'validation_error');

        $this->assertSame([self::RELOAD], Arr::first($response->json('errors')));
        $this->assertLayout('[食品:牛乳] [日用品:洗剤] [薬局:] A B C');
        $this->assertSame(2, $this->list->fresh()->grouping_revision);
    }

    /**
     * @return array<string, array{\Closure}>
     */
    public static function invalidPlacements(): array
    {
        return [
            '配列でない' => [fn () => 'A'],
            '要素が配列でない' => [fn () => [1]],
            '置き場所の省略' => [fn () => [['item_id' => $this->items['A']->id]]],
            '項目の重複' => [fn () => array_fill(0, 2, ['item_id' => $this->items['A']->id, 'above_group_id' => null])],
            'ほかのリストの項目' => [fn ($other) => [['item_id' => $other->id, 'above_group_id' => null]]],
            'グループの中の項目' => [fn () => [['item_id' => $this->items['牛乳']->id, 'above_group_id' => null]]],
            '知らないグループ' => [fn () => [['item_id' => $this->items['A']->id, 'above_group_id' => 999999]]],
        ];
    }

    // ---- グループがなくなる・増える（API-30・38・75・76）

    public function test_グループをまとめて削除しても、上に置いた項目は同じ所に残る(): void
    {
        $this->place('A', '食品');
        $this->place('B', '日用品');
        $this->place('C', '薬局');
        $this->items['B']->delete();

        $this->actingAsUser($this->user)->postJson("/api/lists/{$this->list->id}/items/bulk-delete", [
            'item_ids' => [$this->items['牛乳']->id, $this->items['洗剤']->id],
            'group_ids' => [$this->groups['食品']->id, $this->groups['日用品']->id],
        ])->assertOk();
        $this->assertLayout('A C [薬局:]');

        // 削除していた項目も、戻すと同じ所へ戻る（API-25）
        $this->actingAsUser($this->user)->postJson("/api/items/{$this->items['B']->id}/restore")
            ->assertOk()->assertJsonPath('data.above_group_id', $this->groups['薬局']->id);
        $this->assertLayout('A B C [薬局:]');

        $this->actingAsUser($this->user)->postJson("/api/lists/{$this->list->id}/items/bulk-delete", [
            'item_ids' => [], 'group_ids' => [$this->groups['薬局']->id],
        ])->assertOk();
        $this->assertLayout('A B C');
        $this->assertSame(0, $this->list->items()->whereNotNull('above_group_id')->count());
    }

    public function test_グループの間の項目をグループにすると、その場所に作る(): void
    {
        foreach (['A', 'B', 'C'] as $name) {
            $this->place($name, '日用品');
        }

        $this->actingAsUser($this->user)->postJson("/api/items/{$this->items['B']->id}/convert-to-group")->assertCreated();

        $this->assertLayout('[食品:牛乳] A [B:] C [日用品:洗剤] [薬局:]');
    }

    public function test_グループを項目にすると、上に置いた項目は残り、見出しと中の項目はいちばん下へ入る(): void
    {
        $this->place('A', '日用品');

        $this->actingAsUser($this->user)->postJson("/api/groups/{$this->groups['日用品']->id}/convert-to-item")->assertCreated();

        $this->assertLayout('[食品:牛乳] A [薬局:] B C 日用品 洗剤');
    }

    public function test_グループ整理で置き場所を保存する(): void
    {
        $this->saveGrouping(['新規', '薬局', '食品', '日用品'], ['A' => 'new1', 'B' => $this->key('食品'), 'C' => null], [
            'new_items' => [['key' => 'n1', 'name' => '足した項目', 'group_key' => null, 'above_group_key' => $this->key('日用品')]],
            'item_ids' => [...array_map(fn ($item) => $item->id, array_values($this->items)), 'n1'],
        ])->assertOk();
        $this->assertLayout('A [新規:] [薬局:] B [食品:牛乳] 足した項目 [日用品:洗剤] C');

        // 同じ内容の保存では、版も更新日時も変えない（28-05）
        $list = $this->list->fresh();
        $this->groups['新規'] = $list->groups()->where('name', '新規')->firstOrFail();
        $places = ['A' => $this->key('新規'), 'B' => $this->key('食品'), '足した項目' => $this->key('日用品'), 'C' => null];
        $body = fn (array $places) => $this->actingAsUser($this->user)->putJson("/api/lists/{$list->id}/grouping", [
            'base_revision' => $list->grouping_revision,
            'groups' => $list->groups()->orderBy('sort_order')->get()->map(fn ($group) => [
                'key' => 'g'.$group->id, 'id' => $group->id, 'name' => $group->name, 'check_mode' => 'normal',
            ])->all(),
            'assignments' => $list->items()->get()->map(fn ($item) => [
                'item_id' => $item->id,
                'group_key' => $item->group_id === null ? null : 'g'.$item->group_id,
                'above_group_key' => $places[$item->name] ?? null,
            ])->all(),
        ])->assertOk();
        $body($places);
        $this->assertSame($list->grouping_revision, $list->fresh()->grouping_revision);

        // 置き場所だけを変えても保存する
        $body([...$places, 'A' => null]);
        $this->assertSame($list->grouping_revision + 1, $list->fresh()->grouping_revision);
        $this->assertLayout('[新規:] [薬局:] B [食品:牛乳] 足した項目 [日用品:洗剤] A C');
    }

    public function test_グループ整理で置き場所を省略したら今のまま、消したグループの上の項目は次のグループの上に残る(): void
    {
        $this->place('A', '食品');
        $this->place('B', '日用品');

        // 食品を消し、残りの順も入れ替える。中の牛乳はいちばん下の未分類になる
        $this->saveGrouping(['薬局', '日用品'], [])->assertOk();

        $this->assertLayout('[薬局:] A B [日用品:洗剤] 牛乳 C');
    }

    public function test_グループ整理の置き場所が正しくなければ422で、何も変えない(): void
    {
        foreach ([['A' => 'g999999'], ['A' => 1], ['牛乳' => $this->key('食品')]] as $above) {
            $response = $this->saveGrouping(['食品', '日用品', '薬局'], $above)->assertUnprocessable();
            $this->assertSame([self::RELOAD], Arr::first($response->json('errors')));
        }

        $this->assertLayout('[食品:牛乳] [日用品:洗剤] [薬局:] A B C');
        $this->assertSame(2, $this->list->fresh()->grouping_revision);
    }

    // ---- 読む・写す（API-16・17・29・48・49・50・52）

    public function test_グループ整理の読み込みにも置き場所を返す(): void
    {
        $this->place('A', '食品');

        $items = $this->actingAsUser($this->user)->getJson("/api/lists/{$this->list->id}/grouping")->assertOk()->json('data.items');

        $this->assertSame($this->groups['食品']->id, collect($items)->firstWhere('name', 'A')['above_group_id']);
        $this->assertNull(collect($items)->firstWhere('name', 'B')['above_group_id']);
    }

    public function test_自分の複製は、隠したグループも含めて同じ場所に置く(): void
    {
        $this->place('A', '食品');
        $this->place('B', '薬局');
        $this->groups['食品']->update(['is_hidden' => true]);

        $id = $this->actingAsUser($this->user)->postJson("/api/lists/{$this->list->id}/duplicate", ['title' => '複製'])->assertCreated()->json('data.id');

        $this->assertLayout('A [食品:牛乳] [日用品:洗剤] B [薬局:] C', PackingList::findOrFail($id));
    }

    public function test_公開とリンクでは、隠したグループの上の項目を次に見えるグループの上に出す(): void
    {
        $this->place('A', '食品');
        $this->place('B', '薬局');
        $this->groups['食品']->update(['is_hidden' => true]);
        $this->groups['薬局']->update(['is_hidden' => true]);
        $expected = 'A [日用品:洗剤] B C';

        $this->actingAsUser($this->user)->postJson("/api/lists/{$this->list->id}/public-content")->assertSuccessful();
        $publicId = $this->publicId($this->list);
        $this->assertSame($expected, $this->layoutOf($this->getJson("/api/public/lists/{$publicId}")->assertOk()->json('data')));

        $other = User::factory()->create();
        $copied = $this->actingAsUser($other)->postJson("/api/public/lists/{$publicId}/copy")->assertCreated()->json('data.id');
        $this->assertSame($expected, $this->layoutOf($this->actingAsUser($other)->getJson("/api/lists/{$copied}")->json('data')));

        $this->list->forceFill(['share_token' => str_repeat('a', 32)])->save();
        $shared = '/api/shared/lists/'.str_repeat('a', 32);
        $this->assertSame($expected, $this->layoutOf($this->getJson($shared)->assertOk()->json('data')));
        $copied = $this->actingAsUser($other)->postJson("{$shared}/copy")->assertCreated()->json('data.id');
        $this->assertSame($expected, $this->layoutOf($this->actingAsUser($other)->getJson("/api/lists/{$copied}")->json('data')));

        // 元のリストの置き場所は変えない
        $this->assertSame($this->groups['食品']->id, $this->items['A']->fresh()->above_group_id);
    }

    public function test_ほかのリストへ移した項目は、移し先のいちばん下に入る(): void
    {
        $this->place('A', '食品');
        $to = PackingList::factory()->for($this->user)->create();
        $group = PackingListGroup::factory()->for($to)->create(['name' => '旅行', 'sort_order' => 0]);

        $this->actingAsUser($this->user)->postJson("/api/lists/{$this->list->id}/items/move", [
            'item_ids' => [$this->items['A']->id], 'destination_list_id' => $to->id,
        ])->assertSuccessful();

        $this->assertLayout('[旅行:] A', $to);
        $this->assertNull($this->items['A']->fresh()->above_group_id);
        $this->assertNotNull($group);
    }
}
