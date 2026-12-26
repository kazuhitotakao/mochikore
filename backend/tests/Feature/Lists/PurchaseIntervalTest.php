<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use App\Models\PackingListItemCheck;
use App\Models\User;
use App\Services\PurchaseIntervalService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * F-50・D-278：買い物のリストの項目の、普段の購入間隔（API-07・11・37 の purchase_interval_days）。
 * 計算そのものは Tests\Unit\PurchaseIntervalTest で確かめる。
 */
class PurchaseIntervalTest extends ListApiTestCase
{
    private User $owner;

    private User $member;

    private PackingList $list;

    protected function setUp(): void
    {
        parent::setUp();

        $this->at('2026-12-01 09:00:00');
        $this->owner = User::factory()->create();
        $this->member = User::factory()->create();
        $this->list = $this->shoppingList();
    }

    /**
     * 1つのテストの中で所有者・メンバーを入れ替えて送るので、前の人のログインを残さない。
     */
    protected function actingAsUser(User $user): static
    {
        $this->app['auth']->forgetGuards();

        return parent::actingAsUser($user);
    }

    private function shoppingList(string $category = '買い物'): PackingList
    {
        return PackingList::factory()->for($this->owner)->create(['category_id' => $this->categoryId($category), 'grouping_revision' => 3]);
    }

    /**
     * 時刻を日本時間で止める。
     */
    private function at(string $time): void
    {
        $this->travelTo(Carbon::parse($time));
    }

    /**
     * 渡した日時（日本時間。古い順）にチェックを付けてきた、チェック済みの項目。
     *
     * @param  list<string>  $times
     */
    private function bought(string $name, array $times, ?PackingList $list = null, ?PackingListGroup $group = null): PackingListItem
    {
        $item = PackingListItem::factory()->for($list ?? $this->list)->make(['name' => $name, 'is_checked' => $times !== []]);
        $item->group_id = $group?->id;
        $item->forceFill([
            'last_checked_at' => $times === [] ? null : Carbon::parse(end($times)),
            'previous_checked_at' => count($times) > 1 ? Carbon::parse($times[count($times) - 2]) : null,
            'checked_by' => $times === [] ? null : $this->owner->id,
        ])->save();
        foreach ($times as $time) {
            PackingListItemCheck::insert(['packing_list_item_id' => $item->id, 'checked_at' => Carbon::parse($time), 'checked_by' => $this->owner->id]);
        }

        return $item;
    }

    /**
     * API-07 の purchase_interval_days を、項目の名前ごとに返す。
     *
     * @return array<string, float|int|null>
     */
    private function intervals(?User $viewer = null, ?PackingList $list = null): array
    {
        $list ??= $this->list;

        return collect($this->actingAsUser($viewer ?? $this->owner)->getJson("/api/lists/{$list->id}")->assertOk()->json('data.items'))
            ->mapWithKeys(function (array $item) {
                $this->assertArrayHasKey('purchase_interval_days', $item);

                return [$item['name'] => $item['purchase_interval_days']];
            })->all();
    }

    private function check(PackingListItem $item, bool $checked = true, ?User $user = null): float|int|null
    {
        return $this->actingAsUser($user ?? $this->owner)->patchJson("/api/items/{$item->id}", ['is_checked' => $checked])
            ->assertOk()->json('data.purchase_interval_days');
    }

    public function test_購入日が3日以上ある項目だけ、普段の購入間隔を返す(): void
    {
        $this->bought('一度も', []);
        $this->bought('1日', ['2026-11-01 09:00']);
        $this->bought('2日', ['2026-11-01 09:00', '2026-11-05 09:00']);
        $this->bought('3日', ['2026-11-01 09:00', '2026-11-05 09:00', '2026-11-10 09:00']);
        $this->bought('不規則', ['2026-11-01 09:00', '2026-11-05 09:00', '2026-11-25 09:00']);

        $this->assertEquals(['一度も' => null, '1日' => null, '2日' => null, '3日' => 4.5, '不規則' => null], $this->intervals());
    }

    public function test_日付は日本時間で分け、同じ日の複数回は1回に数える(): void
    {
        // 日本時間の0時の前後は別の日（UTC ではどちらも 11/5）。同じ日の朝と夜は1回
        $this->bought('0時の前後', ['2026-11-01 09:00', '2026-11-05 23:59', '2026-11-06 00:01', '2026-11-11 09:00']);
        $this->bought('朝と夜', ['2026-11-01 00:05', '2026-11-01 23:50', '2026-11-05 07:00', '2026-11-05 20:00']);

        // 4・1・5日。朝と夜は 11/1 と 11/5 の2日だけ
        $this->assertEquals(['0時の前後' => 4, '朝と夜' => null], $this->intervals());
    }

    public function test_買い物以外のリストでは計算せず、履歴も読まない(): void
    {
        $travel = $this->shoppingList('旅行・お泊まり');
        $this->bought('牛乳', ['2026-11-01 09:00', '2026-11-05 09:00', '2026-11-09 09:00'], $travel);

        DB::enableQueryLog();
        $this->assertSame(['牛乳' => null], $this->intervals(list: $travel));

        $this->assertSame(0, $this->checkQueries());
    }

    public function test_履歴に行のない最後のチェックも、履歴の画面と同じく1回に数える(): void
    {
        $milk = $this->bought('牛乳', ['2026-11-01 09:00', '2026-11-05 09:00']);
        // D-264 より前に付けたチェックは、日時だけがあり履歴の行がない
        $milk->forceFill(['last_checked_at' => Carbon::parse('2026-11-09 09:00')])->save();

        $this->assertEquals(['牛乳' => 4], $this->intervals());
    }

    public function test_チェックを付けた応答で新しい間隔を返し、押し間違いで戻したら前の間隔に戻す(): void
    {
        $milk = $this->bought('牛乳', ['2026-11-21 09:00', '2026-11-25 09:00']);
        // D-245：外して1分以内の付け直しは、前の記録のまま
        $this->assertNull($this->check($milk, false));
        $this->assertNull($this->check($milk));
        $this->assertNull($this->check($milk, false));
        $this->at('2026-12-01 09:02:00');

        // 12/1 にチェック：4日と6日 → 5日
        $this->assertEquals(5, $this->check($milk));
        $this->assertEquals(['牛乳' => 5], $this->intervals());

        // D-122：1分以内に外したら、そのチェックはなかったことにする
        $this->at('2026-12-01 09:02:30');
        $this->assertNull($this->check($milk, false));
        $this->assertSame(['牛乳' => null], $this->intervals());
    }

    public function test_見出しからまとめて付けた応答でも、項目ごとの新しい間隔を返す(): void
    {
        $milk = $this->bought('牛乳', ['2026-11-21 09:00', '2026-11-26 09:00']);
        $egg = $this->bought('卵', ['2026-11-21 09:00']);
        PackingListItem::whereKey([$milk->id, $egg->id])->update(['is_checked' => false]);

        $this->actingAsUser($this->owner)->patchJson("/api/lists/{$this->list->id}/items/checks", ['item_ids' => [$milk->id, $egg->id], 'is_checked' => true])
            ->assertOk()
            ->assertJsonPath('data.0.purchase_interval_days', 5)
            ->assertJsonPath('data.1.purchase_interval_days', null);
    }

    public function test_「追加」で戻しただけでは間隔を変えず、その後のチェックを新しい購入に数える(): void
    {
        $milk = $this->bought('牛乳', ['2026-11-19 09:00', '2026-11-23 09:00', '2026-11-27 09:00']);
        $reuse = fn () => $this->actingAsUser($this->owner)
            ->postJson("/api/lists/{$this->list->id}/items/bulk", ['saved_item_ids' => [], 'item_ids' => [$milk->id], 'base_revision' => 3])
            ->assertCreated()
            // 履歴を変えない応答には入れない（画面は前の値を残す）
            ->assertJsonMissingPath('data.unchecked_items.0.purchase_interval_days');

        $reuse();
        $this->assertEquals(['牛乳' => 4], $this->intervals());

        // D-272：「元に戻す」は購入に数えない
        $undone = $this->actingAsUser($this->owner)->patchJson("/api/items/{$milk->id}", ['is_checked' => true, 'undo_reuse' => true])->assertOk();
        $this->assertEquals(4, $undone->json('data.purchase_interval_days'));
        $this->assertTrue($undone->json('data.is_checked'));

        // 戻してから12/3に買う：4・4・6日 → 4日
        $reuse();
        $this->at('2026-12-03 09:00:00');
        $this->assertEquals(4, $this->check($milk));
        $this->assertSame(4, PackingListItemCheck::where('packing_list_item_id', $milk->id)->count());
    }

    public function test_共同編集では、誰のチェックでも同じ間隔をみんなに返す(): void
    {
        $this->list->members()->create(['user_id' => $this->member->id]);
        $milk = $this->bought('牛乳', ['2026-11-23 09:00', '2026-11-27 09:00']);
        $this->check($milk, false);
        $this->at('2026-12-01 09:02:00');

        $this->assertEquals(4, $this->check($milk, true, $this->member));

        $this->assertEquals(['牛乳' => 4], $this->intervals());
        $this->assertEquals(['牛乳' => 4], $this->intervals($this->member));
    }

    public function test_自分だけのグループの項目の間隔は、作った本人にだけ返す(): void
    {
        $this->list->members()->create(['user_id' => $this->member->id]);
        $group = PackingListGroup::factory()->for($this->list)->make(['name' => '薬局', 'sort_order' => 0]);
        $group->private_user_id = $this->member->id;
        $group->save();
        $times = ['2026-11-19 09:00', '2026-11-23 09:00', '2026-11-27 09:00'];
        $this->bought('牛乳', $times);
        $secret = $this->bought('目薬', $times, group: $group);

        $this->assertEquals(['牛乳' => 4, '目薬' => 4], $this->intervals($this->member));
        $this->assertEquals(['牛乳' => 4], $this->intervals($this->owner));
        $this->actingAsUser($this->owner)->patchJson("/api/items/{$secret->id}", ['is_checked' => false])->assertNotFound();
        $this->actingAsUser(User::factory()->create())->getJson("/api/lists/{$this->list->id}")->assertNotFound();
    }

    public function test_履歴は項目の数にかかわらず1回で読む(): void
    {
        for ($number = 1; $number <= 12; $number++) {
            $this->bought('項目'.$number, ['2026-11-19 09:00', '2026-11-23 09:00', '2026-11-27 09:00']);
        }

        DB::enableQueryLog();
        $intervals = $this->intervals();

        $this->assertSame(12, count(array_filter($intervals)));
        $this->assertSame(1, $this->checkQueries());
    }

    /**
     * 記録を始めてから、チェックの履歴を読んだ問い合わせの数。
     */
    private function checkQueries(): int
    {
        return collect(DB::getQueryLog())->filter(fn (array $query) => str_contains($query['query'], 'packing_list_item_checks'))->count();
    }

    public function test_残している10件の履歴だけで、直近の6日分の購入日がそろう(): void
    {
        $this->assertGreaterThan(PurchaseIntervalService::MAX_INTERVALS, PackingListItemCheck::MAX_PER_ITEM);
        $milk = $this->bought('牛乳', ['2026-08-01 09:00']);
        // 30日ごとに2回、その後は1週間ごとに9回
        foreach ([30, 30, 7, 7, 7, 7, 7, 7, 7, 7, 7] as $days) {
            $this->travel($days)->days();
            $this->check($milk, false);
            $this->travel(2)->minutes();
            $this->check($milk);
        }

        $this->assertSame(PackingListItemCheck::MAX_PER_ITEM, $milk->checks()->count());
        $this->assertEquals(['牛乳' => 7], $this->intervals());
    }
}
