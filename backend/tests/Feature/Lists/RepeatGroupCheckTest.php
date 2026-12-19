<?php

namespace Tests\Feature\Lists;

use App\Enums\GroupCheckMode;
use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Testing\TestResponse;

/**
 * D-122 繰り返し利用のグループ：チェックを付けた日時（前回の日付）を覚える。チェックは自動では外さず、利用者が外す。
 * 外しても日時は残し、付けてから1分以内に1件ずつ外したときだけ、押し間違いとして付ける前の日時へ戻す。
 * D-245：1件ずつ外してから1分以内に付け直したら、外したのを取り消したとみなし、前の日時を残す。
 */
class RepeatGroupCheckTest extends ListApiTestCase
{
    private User $user;

    private PackingList $list;

    private PackingListGroup $repeat;

    private PackingListGroup $normal;

    /** 繰り返し利用のグループの持ち物 */
    private PackingListItem $milk;

    private PackingListItem $egg;

    /** 通常のグループの持ち物 */
    private PackingListItem $miso;

    /** グループに入っていない持ち物 */
    private PackingListItem $tissue;

    protected function setUp(): void
    {
        parent::setUp();

        $this->at('2026-11-20 09:00:00');
        $this->user = User::factory()->create();
        $this->list = PackingList::factory()->for($this->user)->create(['grouping_revision' => 3]);
        $this->repeat = PackingListGroup::factory()->for($this->list)->create([
            'name' => 'いつもの買い物', 'sort_order' => 0, 'check_mode' => GroupCheckMode::Repeat,
        ]);
        $this->normal = PackingListGroup::factory()->for($this->list)->create(['name' => 'その他の買い物', 'sort_order' => 1]);
        $this->milk = $this->item('牛乳', 1, $this->repeat);
        $this->egg = $this->item('卵', 2, $this->repeat);
        $this->miso = $this->item('味噌', 3, $this->normal);
        $this->tissue = $this->item('ティッシュ', 4, null);
    }

    private function item(string $name, int $sortOrder, ?PackingListGroup $group): PackingListItem
    {
        return PackingListItem::factory()->for($this->list)->create([
            'name' => $name, 'sort_order' => $sortOrder, 'group_id' => $group?->id,
        ]);
    }

    /**
     * 時刻を日本時間で止める。
     */
    private function at(string $time): Carbon
    {
        $moment = Carbon::parse($time);
        $this->travelTo($moment);

        return $moment;
    }

    private function check(PackingListItem $item, bool $checked = true): TestResponse
    {
        return $this->actingAsUser($this->user)->patchJson("/api/items/{$item->id}", ['is_checked' => $checked]);
    }

    /**
     * @param  list<PackingListItem>  $items
     */
    private function bulkCheck(array $items, bool $checked): TestResponse
    {
        return $this->actingAsUser($this->user)->patchJson("/api/lists/{$this->list->id}/items/checks", [
            'item_ids' => array_map(fn (PackingListItem $item) => $item->id, $items),
            'is_checked' => $checked,
        ]);
    }

    /**
     * API-07 を読み、持ち物の名前 → 持ち物 にして返す。
     *
     * @return array<string, array<string, mixed>>
     */
    private function showItems(): array
    {
        return collect($this->actingAsUser($this->user)->getJson("/api/lists/{$this->list->id}")->assertOk()->json('data.items'))
            ->keyBy('name')->all();
    }

    public function test_チェックを付けた日時を覚え、設定と前回の日付を返す(): void
    {
        $listUpdatedAt = $this->list->fresh()->updated_at;
        $checkedAt = $this->at('2026-11-25 10:00:00');

        $this->check($this->milk)->assertOk()
            ->assertJsonPath('data.is_checked', true)
            ->assertJsonPath('data.last_checked_at', $checkedAt->toJSON());

        $response = $this->getJson("/api/lists/{$this->list->id}")->assertOk()
            ->assertJsonPath('data.groups.0.check_mode', 'repeat')
            ->assertJsonPath('data.groups.1.check_mode', 'normal');
        $items = collect($response->json('data.items'))->keyBy('name');
        $this->assertTrue($items['牛乳']['is_checked']);
        $this->assertSame($checkedAt->toJSON(), $items['牛乳']['last_checked_at']);
        $this->assertNull($items['卵']['last_checked_at']);

        // D-25：チェックだけなので、revision も親リストの更新日時も変えない
        $list = $this->list->fresh();
        $this->assertSame(3, $list->grouping_revision);
        $this->assertTrue($list->updated_at->equalTo($listUpdatedAt));
    }

    public function test_どのグループの持ち物でも日時を覚える(): void
    {
        $checkedAt = $this->at('2026-11-25 10:00:00');

        $this->check($this->miso)->assertOk()->assertJsonPath('data.last_checked_at', $checkedAt->toJSON());
        $this->check($this->tissue)->assertOk()->assertJsonPath('data.last_checked_at', $checkedAt->toJSON());
    }

    public function test_日付が変わっても、チェックは外れず前回の日付も残る(): void
    {
        $checkedAt = $this->at('2026-11-25 23:59:00');
        $this->check($this->milk)->assertOk();
        $this->check($this->miso)->assertOk();
        // この機能より前に付けたチェック（日時を覚えていない）も外さない
        $this->egg->forceFill(['is_checked' => true])->save();
        $listUpdatedAt = $this->list->fresh()->updated_at;

        $this->at('2026-11-27 08:00:00');
        $items = $this->showItems();

        $this->assertTrue($items['牛乳']['is_checked']);
        $this->assertSame($checkedAt->toJSON(), $items['牛乳']['last_checked_at']);
        $this->assertTrue($items['卵']['is_checked']);
        $this->assertNull($items['卵']['last_checked_at']);
        $this->assertTrue($items['味噌']['is_checked']);

        // グループ整理の読み込み（API-29）でも外さない
        $grouping = collect($this->actingAsUser($this->user)->getJson("/api/lists/{$this->list->id}/grouping")->assertOk()
            ->assertJsonPath('data.groups.0.check_mode', 'repeat')
            ->json('data.items'))->keyBy('name');
        $this->assertTrue($grouping['牛乳']['is_checked']);

        $this->assertTrue($this->milk->fresh()->is_checked);
        $list = $this->list->fresh();
        $this->assertSame(3, $list->grouping_revision);
        $this->assertTrue($list->updated_at->equalTo($listUpdatedAt));
    }

    public function test_付けてから1分以内に外すと、付ける前の日付に戻る(): void
    {
        // 初めてのチェックをすぐ外すと、まだチェックしていない状態に戻る
        $this->at('2026-11-23 09:00:00');
        $this->check($this->egg)->assertOk();
        $this->check($this->egg, false)->assertOk()->assertJsonPath('data.last_checked_at', null);

        // 買った日に使い切って外しても、日付は残る
        $before = $this->at('2026-11-23 09:30:00');
        $this->check($this->milk)->assertOk();
        $this->at('2026-11-23 18:00:00');
        $this->check($this->milk, false)->assertOk()->assertJsonPath('data.last_checked_at', $before->toJSON());

        // 2日後に付けて、ちょうど1分後に押し間違いとして外す
        $this->at('2026-11-25 10:00:00');
        $this->check($this->milk)->assertOk()->assertJsonPath('data.last_checked_at', now()->toJSON());
        $this->at('2026-11-25 10:01:00');
        $this->check($this->milk, false)->assertOk()
            ->assertJsonPath('data.is_checked', false)
            ->assertJsonPath('data.last_checked_at', $before->toJSON());

        // もう一度付けて外しても、同じ日付に戻る
        $this->check($this->milk)->assertOk();
        $this->check($this->milk, false)->assertOk()->assertJsonPath('data.last_checked_at', $before->toJSON());
    }

    public function test_付けてから1分を過ぎて外すと、同じ日でも前回の日付を残す(): void
    {
        $checkedAt = $this->at('2026-11-25 10:00:00');
        $this->check($this->milk)->assertOk();

        $this->at('2026-11-25 10:01:01');
        $this->check($this->milk, false)->assertOk()
            ->assertJsonPath('data.is_checked', false)
            ->assertJsonPath('data.last_checked_at', $checkedAt->toJSON());

        // 次に付けてすぐ外したときは、残した日付へ戻る
        $this->at('2026-11-28 09:00:00');
        $this->check($this->milk)->assertOk();
        $this->check($this->milk, false)->assertOk()->assertJsonPath('data.last_checked_at', $checkedAt->toJSON());
    }

    public function test_共同編集のメンバーが1分以内に外したときも、付ける前の日付に戻る(): void
    {
        $member = User::factory()->create();
        $this->list->members()->create(['user_id' => $member->id]);
        $before = $this->at('2026-11-23 09:00:00');
        $this->check($this->milk)->assertOk();
        $this->at('2026-11-23 18:00:00');
        $this->check($this->milk, false)->assertOk();

        // 所有者が付けた直後に、メンバーが外す。経過はサーバーの時刻で数える
        $this->at('2026-11-25 10:00:00');
        $this->check($this->milk)->assertOk();
        $this->at('2026-11-25 10:00:30');
        $this->app['auth']->forgetGuards();
        $this->actingAsUser($member)->patchJson("/api/items/{$this->milk->id}", ['is_checked' => false])
            ->assertOk()
            ->assertJsonPath('data.last_checked_at', $before->toJSON());
    }

    public function test_同じ状態の送り直しや名前の変更では、日時を変えない(): void
    {
        $checkedAt = $this->at('2026-11-25 10:00:00');
        $this->check($this->milk)->assertOk();

        $this->at('2026-11-25 10:00:20');
        $this->check($this->milk)->assertOk()->assertJsonPath('data.last_checked_at', $checkedAt->toJSON());
        $this->actingAsUser($this->user)->patchJson("/api/items/{$this->milk->id}", ['name' => '低脂肪乳'])
            ->assertOk()
            ->assertJsonPath('data.is_checked', true)
            ->assertJsonPath('data.last_checked_at', $checkedAt->toJSON());

        // 外した状態の送り直しでも、付ける前の日付をもう一度さかのぼらない
        $this->check($this->milk, false)->assertOk()->assertJsonPath('data.last_checked_at', null);
        $this->check($this->milk, false)->assertOk()->assertJsonPath('data.last_checked_at', null);
    }

    public function test_まとめてチェックでも日時を覚え、まとめて外すと1分以内でも日付を残す(): void
    {
        $this->at('2026-11-23 09:00:00');
        $this->check($this->egg)->assertOk();
        $this->check($this->egg, false)->assertOk();

        $first = $this->at('2026-11-25 10:00:00');
        $this->check($this->milk)->assertOk();

        // すでにチェック済みの持ち物（牛乳）は日時を進めず、変わる持ち物（卵）だけ今の日時にする
        $second = $this->at('2026-11-25 10:00:10');
        $this->bulkCheck([$this->milk, $this->egg], true)->assertOk()
            ->assertJsonPath('data.0.name', '牛乳')
            ->assertJsonPath('data.0.last_checked_at', $first->toJSON())
            ->assertJsonPath('data.1.name', '卵')
            ->assertJsonPath('data.1.is_checked', true)
            ->assertJsonPath('data.1.last_checked_at', $second->toJSON());

        // グループ単位でまとめて外すときは、付けてからの時間に関係なく日付を残す
        $this->at('2026-11-25 10:00:20');
        $this->bulkCheck([$this->milk, $this->egg], false)->assertOk()
            ->assertJsonPath('data.0.is_checked', false)
            ->assertJsonPath('data.0.last_checked_at', $first->toJSON())
            ->assertJsonPath('data.1.is_checked', false)
            ->assertJsonPath('data.1.last_checked_at', $second->toJSON());
    }

    public function test_チェックを全部外しても、前回の日付は残る(): void
    {
        $checkedAt = $this->at('2026-11-25 10:00:00');
        $this->check($this->milk)->assertOk();
        $this->check($this->miso)->assertOk();

        $this->actingAsUser($this->user)->postJson("/api/lists/{$this->list->id}/reset-checks")->assertNoContent();

        $items = $this->showItems();
        foreach (['牛乳', '味噌'] as $name) {
            $this->assertFalse($items[$name]['is_checked']);
            $this->assertSame($checkedAt->toJSON(), $items[$name]['last_checked_at']);
        }
    }

    public function test_外してから1分以内に付け直すと、前回の日付を残す(): void
    {
        $before = $this->at('2026-11-22 09:00:00');
        $this->check($this->milk)->assertOk();

        // 3日後に外して、30秒後に付け直す（外したのを取り消した）
        $this->at('2026-11-25 10:00:00');
        $this->check($this->milk, false)->assertOk()->assertJsonPath('data.last_checked_at', $before->toJSON());
        $this->at('2026-11-25 10:00:30');
        $this->check($this->milk)->assertOk()
            ->assertJsonPath('data.is_checked', true)
            ->assertJsonPath('data.last_checked_at', $before->toJSON())
            ->assertJsonMissingPath('data.unchecked_at');

        $milk = $this->milk->fresh();
        $this->assertSame($this->user->id, $milk->checked_by);
        $this->assertNull($milk->previous_checked_at);
        $this->assertNull($milk->unchecked_at);

        // もう一度外して、ちょうど1分後に付け直しても残す
        $this->at('2026-11-25 10:00:40');
        $this->check($this->milk, false)->assertOk();
        $this->at('2026-11-25 10:01:40');
        $this->check($this->milk)->assertOk()->assertJsonPath('data.last_checked_at', $before->toJSON());
    }

    public function test_外してから1分を過ぎて付け直すと、今の日時を記録する(): void
    {
        $before = $this->at('2026-11-22 09:00:00');
        $this->check($this->milk)->assertOk();

        $this->at('2026-11-25 10:00:00');
        $this->check($this->milk, false)->assertOk();
        $checkedAt = $this->at('2026-11-25 10:01:01');
        $this->check($this->milk)->assertOk()->assertJsonPath('data.last_checked_at', $checkedAt->toJSON());

        // すぐ外すと、付け間違いとして前の日付に戻る（D-122）
        $this->check($this->milk, false)->assertOk()->assertJsonPath('data.last_checked_at', $before->toJSON());
    }

    public function test_付け間違いを取り消した後の付け直しは、今の日時を記録する(): void
    {
        $before = $this->at('2026-11-22 09:00:00');
        $this->check($this->milk)->assertOk();
        $this->at('2026-11-22 18:00:00');
        $this->check($this->milk, false)->assertOk();

        // 付けてすぐ外す（付け間違いの取り消し）。その後の付け直しは、外してから1分以内でも新しいチェック
        $this->at('2026-11-25 10:00:00');
        $this->check($this->milk)->assertOk();
        $this->at('2026-11-25 10:00:10');
        $this->check($this->milk, false)->assertOk()->assertJsonPath('data.last_checked_at', $before->toJSON());
        $checkedAt = $this->at('2026-11-25 10:00:20');
        $this->check($this->milk)->assertOk()->assertJsonPath('data.last_checked_at', $checkedAt->toJSON());
    }

    public function test_共同編集のメンバーが1分以内に付け直したときも、前回の日付と付けた人を残す(): void
    {
        $member = User::factory()->create();
        $this->list->members()->create(['user_id' => $member->id]);
        $before = $this->at('2026-11-22 09:00:00');
        $this->check($this->milk)->assertOk();

        // 所有者が外した直後に、メンバーが付け直す。経過はサーバーの時刻で数える
        $this->at('2026-11-25 10:00:00');
        $this->check($this->milk, false)->assertOk();
        $this->at('2026-11-25 10:00:30');
        $this->app['auth']->forgetGuards();
        $this->actingAsUser($member)->patchJson("/api/items/{$this->milk->id}", ['is_checked' => true])
            ->assertOk()
            ->assertJsonPath('data.is_checked', true)
            ->assertJsonPath('data.last_checked_at', $before->toJSON());
        $this->assertSame($this->user->id, $this->milk->fresh()->checked_by);
    }

    public function test_まとめて外した後は、1分以内に付け直しても今の日時を記録する(): void
    {
        $this->at('2026-11-22 09:00:00');
        $this->bulkCheck([$this->milk, $this->egg], true)->assertOk();

        // 卵は1件ずつ外した直後に、見出しからまとめて外す（次に使う準備）
        $this->at('2026-11-25 10:00:00');
        $this->check($this->egg, false)->assertOk();
        $this->at('2026-11-25 10:00:10');
        $this->bulkCheck([$this->milk, $this->egg], false)->assertOk();
        $this->assertNull($this->egg->fresh()->unchecked_at);

        $checkedAt = $this->at('2026-11-25 10:00:20');
        $this->check($this->milk)->assertOk()->assertJsonPath('data.last_checked_at', $checkedAt->toJSON());
        $this->check($this->egg)->assertOk()->assertJsonPath('data.last_checked_at', $checkedAt->toJSON());
    }

    public function test_1件ずつ外した後にまとめて付けると、1分以内でも今の日時を記録する(): void
    {
        $this->at('2026-11-22 09:00:00');
        $this->check($this->milk)->assertOk();

        $this->at('2026-11-25 10:00:00');
        $this->check($this->milk, false)->assertOk();
        $checkedAt = $this->at('2026-11-25 10:00:30');
        $this->bulkCheck([$this->milk, $this->egg], true)->assertOk()
            ->assertJsonPath('data.0.name', '牛乳')
            ->assertJsonPath('data.0.last_checked_at', $checkedAt->toJSON())
            ->assertJsonMissingPath('data.0.unchecked_at');
        $this->assertNull($this->milk->fresh()->unchecked_at);
    }

    public function test_チェックを全部外した後は、1分以内に付け直しても今の日時を記録する(): void
    {
        $this->at('2026-11-22 09:00:00');
        $this->check($this->milk)->assertOk();
        $this->check($this->miso)->assertOk();

        // 牛乳は1件ずつ外した直後に、「チェックを全部外す」（次に使う準備）
        $this->at('2026-11-25 10:00:00');
        $this->check($this->milk, false)->assertOk();
        $this->at('2026-11-25 10:00:10');
        $this->actingAsUser($this->user)->postJson("/api/lists/{$this->list->id}/reset-checks")->assertNoContent();
        $this->assertNull($this->milk->fresh()->unchecked_at);

        $checkedAt = $this->at('2026-11-25 10:00:20');
        $this->check($this->milk)->assertOk()->assertJsonPath('data.last_checked_at', $checkedAt->toJSON());
        $this->check($this->miso)->assertOk()->assertJsonPath('data.last_checked_at', $checkedAt->toJSON());
    }

    public function test_並べ替えで通常のグループへ移しても、前の日のチェックと日付を保つ(): void
    {
        $checkedAt = $this->at('2026-11-24 10:00:00');
        $this->check($this->milk)->assertOk();

        $this->at('2026-11-25 10:00:00');
        $this->actingAsUser($this->user)->patchJson("/api/lists/{$this->list->id}/items/order", [
            'item_ids' => [$this->egg->id, $this->miso->id, $this->tissue->id, $this->milk->id],
            'move' => ['item_id' => $this->milk->id, 'group_id' => null],
        ])->assertNoContent();

        $milk = $this->milk->fresh();
        $this->assertNull($milk->group_id);
        $this->assertTrue($milk->is_checked);
        $this->assertTrue($milk->last_checked_at->equalTo($checkedAt));
    }

    public function test_グループを消しても、残る持ち物のチェックは外さない(): void
    {
        $this->at('2026-11-24 10:00:00');
        $this->check($this->milk)->assertOk();
        $this->check($this->egg)->assertOk();
        // 卵は削除済み。グループが消えた後に戻すと、グループの外（通常）へ戻る
        $this->actingAsUser($this->user)->deleteJson("/api/items/{$this->egg->id}")->assertOk();

        $this->at('2026-11-25 10:00:00');
        // 画面で見えていなかった持ち物（牛乳）はグループと一緒には消さず、グループの外へ移る（D-100）
        $this->actingAsUser($this->user)->postJson("/api/lists/{$this->list->id}/items/bulk-delete", [
            'item_ids' => [], 'group_ids' => [$this->repeat->id],
        ])->assertOk();
        $this->actingAsUser($this->user)->postJson("/api/items/{$this->egg->id}/restore")->assertOk()
            ->assertJsonPath('data.group_id', null)
            ->assertJsonPath('data.is_checked', true);

        $milk = $this->milk->fresh();
        $this->assertNull($milk->group_id);
        $this->assertTrue($milk->is_checked);
    }

    public function test_別のリストへ移動しても、前の日のチェックと日付を保つ(): void
    {
        $destination = PackingList::factory()->for($this->user)->create();
        $old = $this->at('2026-11-24 10:00:00');
        $this->check($this->milk)->assertOk();

        $today = $this->at('2026-11-25 10:00:00');
        $this->check($this->egg)->assertOk();
        $this->actingAsUser($this->user)->postJson("/api/lists/{$this->list->id}/items/move", [
            'item_ids' => [$this->milk->id, $this->egg->id],
            'destination_list_id' => $destination->id,
        ])->assertOk();

        // D-118：移動はチェックと日付を保つ
        $milk = $this->milk->fresh();
        $egg = $this->egg->fresh();
        $this->assertSame($destination->id, $milk->packing_list_id);
        $this->assertTrue($milk->is_checked);
        $this->assertTrue($milk->last_checked_at->equalTo($old));
        $this->assertTrue($egg->is_checked);
        $this->assertTrue($egg->last_checked_at->equalTo($today));
    }

    public function test_別のリストへコピーした持ち物には、日付を写さない(): void
    {
        $destination = PackingList::factory()->for($this->user)->create();
        $this->at('2026-11-25 10:00:00');
        $this->check($this->milk)->assertOk();

        $this->actingAsUser($this->user)->postJson("/api/lists/{$this->list->id}/items/copy", [
            'item_ids' => [$this->milk->id],
            'destination_list_id' => $destination->id,
        ])->assertCreated();

        $copy = $destination->items()->sole();
        $this->assertFalse($copy->is_checked);
        $this->assertNull($copy->last_checked_at);
        $this->assertNull($copy->previous_checked_at);
    }

    public function test_複製は設定を写し、チェックと日付は写さない(): void
    {
        $this->at('2026-11-25 10:00:00');
        $this->check($this->milk)->assertOk();

        $id = $this->actingAsUser($this->user)
            ->postJson("/api/lists/{$this->list->id}/duplicate", ['title' => '来週の買い物'])
            ->assertCreated()->json('data.id');

        $copy = PackingList::findOrFail($id);
        $this->assertSame(
            ['いつもの買い物' => GroupCheckMode::Repeat, 'その他の買い物' => GroupCheckMode::Normal],
            $copy->groups()->orderBy('sort_order')->get()->pluck('check_mode', 'name')->all(),
        );
        $milk = $copy->items()->where('name', '牛乳')->sole();
        $this->assertFalse($milk->is_checked);
        $this->assertNull($milk->last_checked_at);
    }

    public function test_公開リストのコピーも設定を写し、公開の_ap_iは設定だけを返して日付は返さない(): void
    {
        $this->at('2026-11-25 10:00:00');
        $this->check($this->milk)->assertOk();
        $this->publish($this->list);

        // API-16：「繰り返し利用」の印を出すための設定だけを返す
        $this->app['auth']->forgetGuards();
        $response = $this->withoutToken()->getJson("/api/public/lists/{$this->publicId($this->list)}")->assertOk()
            ->assertJsonPath('data.groups.0.check_mode', 'repeat')
            ->assertJsonPath('data.groups.1.check_mode', 'normal');
        foreach ($response->json('data.items') as $item) {
            $this->assertArrayNotHasKey('last_checked_at', $item);
            $this->assertArrayNotHasKey('is_checked', $item);
        }

        // API-17：ほかの人が自分用にコピーする
        $other = User::factory()->create();
        $id = $this->actingAsUser($other)->postJson("/api/public/lists/{$this->publicId($this->list)}/copy")
            ->assertCreated()->json('data.id');

        $copy = PackingList::findOrFail($id);
        $this->assertSame(GroupCheckMode::Repeat, $copy->groups()->where('name', 'いつもの買い物')->sole()->check_mode);
        $this->assertNull($copy->items()->where('name', '牛乳')->sole()->last_checked_at);
    }
}
