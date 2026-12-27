<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use App\Models\PackingListItemCheck;
use App\Models\User;
use App\Services\ListChangeNotifier;
use Illuminate\Support\Carbon;
use Illuminate\Testing\TestResponse;

/**
 * F-51・D-283：チェックの履歴を1件ずつ消す（API-97）。いちばん新しい履歴で、項目がチェック済みなら
 * 「チェックの取り消し」としてチェックも外す。それ以外は履歴だけを消し、チェックは変えない。
 */
class CheckHistoryDeleteTest extends ListApiTestCase
{
    private User $owner;

    private User $member;

    private PackingList $list;

    private PackingListItem $milk;

    private PackingListItem $egg;

    protected function setUp(): void
    {
        parent::setUp();

        $this->at('2026-12-01 09:00:00');
        $this->owner = User::factory()->create(['display_name' => 'おかあさん']);
        $this->member = User::factory()->create(['display_name' => 'たろう']);
        // 買い物のリスト（普段の購入間隔も返る、D-278）
        $this->list = PackingList::factory()->for($this->owner)->create(['category_id' => $this->categoryId('買い物'), 'grouping_revision' => 3]);
        $this->milk = $this->item('牛乳', 1);
        $this->egg = $this->item('卵', 2);
    }

    /**
     * 1つのテストの中で所有者・メンバーを入れ替えて送るので、前の人のログインを残さない。
     */
    protected function actingAsUser(User $user): static
    {
        $this->app['auth']->forgetGuards();

        return parent::actingAsUser($user);
    }

    private function item(string $name, int $sortOrder, ?PackingList $list = null): PackingListItem
    {
        return PackingListItem::factory()->for($list ?? $this->list)->create(['name' => $name, 'sort_order' => $sortOrder]);
    }

    /**
     * 時刻を日本時間で止める。
     */
    private function at(string $time): void
    {
        $this->travelTo(Carbon::parse($time));
    }

    private function check(PackingListItem $item, bool $checked = true, ?User $user = null): void
    {
        $this->actingAsUser($user ?? $this->owner)->patchJson("/api/items/{$item->id}", ['is_checked' => $checked])->assertOk();
    }

    /**
     * 渡した日時（日本時間。古い順）にチェックを付ける。間は1分より後に外すので、どれも履歴に残る。最後はチェック済みのまま。
     */
    private function checkOn(PackingListItem $item, string ...$times): void
    {
        foreach ($times as $index => $time) {
            if ($index > 0) {
                $this->travel(5)->minutes();
                $this->check($item, false);
            }
            $this->at($time);
            $this->check($item);
        }
    }

    private function history(PackingListItem $item, ?User $viewer = null): TestResponse
    {
        return $this->actingAsUser($viewer ?? $this->owner)->getJson("/api/items/{$item->id}/check-history");
    }

    /**
     * @return list<string> 新しい順の日時（日本時間の「12-01 09:00」の形）
     */
    private function times(PackingListItem $item): array
    {
        return collect($this->history($item)->assertOk()->json('data'))
            ->map(fn (array $check) => Carbon::parse($check['checked_at'])->timezone('Asia/Tokyo')->format('m-d H:i'))
            ->all();
    }

    /**
     * 新しい順で $index 番目（0 がいちばん新しい）の履歴の番号。
     */
    private function checkId(PackingListItem $item, int $index): int
    {
        return $item->checks()->orderByDesc('checked_at')->orderByDesc('id')->skip($index)->firstOrFail()->id;
    }

    private function remove(PackingListItem $item, int $checkId, bool $uncheck, ?User $user = null): TestResponse
    {
        return $this->actingAsUser($user ?? $this->owner)
            ->deleteJson("/api/items/{$item->id}/check-history/{$checkId}", ['uncheck' => $uncheck]);
    }

    private function tokyo(?Carbon $at): ?string
    {
        return $at?->timezone('Asia/Tokyo')->format('m-d H:i');
    }

    public function test_いちばん新しい履歴を取り消すと、チェックを外して前回を1つ前へ戻す(): void
    {
        $this->checkOn($this->milk, '2026-12-13 12:10:00', '2026-12-17 17:35:00', '2026-12-21 18:20:00', '2026-12-25 14:32:00');
        // 1分を過ぎてからでも、利用者が選べば取り消せる
        $this->at('2026-12-26 08:00:00');
        $before = $this->list->refresh();

        $this->remove($this->milk, $this->checkId($this->milk, 0), true)->assertOk()
            ->assertJsonPath('data.id', $this->milk->id)
            ->assertJsonPath('data.is_checked', false)
            ->assertJsonPath('data.last_checked_at', '2026-12-21T09:20:00.000000Z')
            ->assertJsonPath('data.previous_checked_at', '2026-12-17T08:35:00.000000Z')
            // 12/13・17・21 の3日が残るので、普段は4日ごと
            ->assertJsonPath('data.purchase_interval_days', 4);

        $this->assertSame(['12-21 18:20', '12-17 17:35', '12-13 12:10'], $this->times($this->milk));
        $milk = $this->milk->refresh();
        $this->assertFalse($milk->is_checked);
        $this->assertNull($milk->unchecked_at);
        $this->assertSame($this->owner->id, $milk->checked_by);
        // チェックだけの変更なので、版も一覧の順番（更新日時）も変えない（D-25）
        $after = $this->list->refresh();
        $this->assertSame(3, $after->grouping_revision);
        $this->assertTrue($before->updated_at->equalTo($after->updated_at));
    }

    public function test_いちばん新しい履歴でも、チェックが外れていれば履歴だけを消す(): void
    {
        $this->checkOn($this->milk, '2026-12-21 18:20:00', '2026-12-25 14:32:00');
        $this->at('2026-12-25 15:00:00');
        $this->check($this->milk, false);

        $this->remove($this->milk, $this->checkId($this->milk, 0), false)->assertOk()
            ->assertJsonPath('data.is_checked', false)
            ->assertJsonPath('data.last_checked_at', '2026-12-21T09:20:00.000000Z')
            ->assertJsonPath('data.previous_checked_at', null);

        $this->assertSame(['12-21 18:20'], $this->times($this->milk));
    }

    public function test_過去の履歴を消しても、チェックと前回は変えず、1つ前だけを入れ直す(): void
    {
        $this->checkOn($this->milk, '2026-12-13 12:10:00', '2026-12-17 17:35:00', '2026-12-21 18:20:00', '2026-12-25 14:32:00');
        $this->at('2026-12-26 08:00:00');

        // 12/21（1つ前）を消す
        $this->remove($this->milk, $this->checkId($this->milk, 1), false)->assertOk()
            ->assertJsonPath('data.is_checked', true)
            ->assertJsonPath('data.last_checked_at', '2026-12-25T05:32:00.000000Z')
            ->assertJsonPath('data.previous_checked_at', '2026-12-17T08:35:00.000000Z')
            // 12/13・17・25：間隔は 4日と8日で、長いほうが短いほうの1.5倍を超えるので出さない
            ->assertJsonPath('data.purchase_interval_days', null);
        $this->assertSame(['12-25 14:32', '12-17 17:35', '12-13 12:10'], $this->times($this->milk));

        // さらに古い履歴（12/13）を消しても、前回・1つ前は変わらない
        $this->remove($this->milk, $this->checkId($this->milk, 2), false)->assertOk()
            ->assertJsonPath('data.is_checked', true)
            ->assertJsonPath('data.last_checked_at', '2026-12-25T05:32:00.000000Z')
            ->assertJsonPath('data.previous_checked_at', '2026-12-17T08:35:00.000000Z');
        $this->assertSame(['12-25 14:32', '12-17 17:35'], $this->times($this->milk));
    }

    public function test_件数が減ると、普段の購入間隔・いつもの・最近買ったものの元になる値も変わる(): void
    {
        $this->checkOn($this->milk, '2026-12-17 17:35:00', '2026-12-21 18:20:00', '2026-12-25 14:32:00');
        $this->at('2026-12-26 08:00:00');
        $this->check($this->milk, false);
        $this->actingAsUser($this->owner)->getJson("/api/lists/{$this->list->id}")->assertOk()
            ->assertJsonPath('data.items.0.purchase_interval_days', 4);

        // 3日分 → 2日分：購入間隔が出なくなる（「いつもの」には残る＝1つ前がある）
        $this->remove($this->milk, $this->checkId($this->milk, 2), false)->assertOk()
            ->assertJsonPath('data.purchase_interval_days', null)
            ->assertJsonPath('data.previous_checked_at', '2026-12-21T09:20:00.000000Z');

        // 2件 → 1件：1つ前がなくなる（「いつもの」から「最近買ったもの」へ）
        $this->remove($this->milk, $this->checkId($this->milk, 1), false)->assertOk()
            ->assertJsonPath('data.last_checked_at', '2026-12-25T05:32:00.000000Z')
            ->assertJsonPath('data.previous_checked_at', null);

        // 1件 → 0件：一度もチェックしていない項目と同じになる。項目は残る
        $this->remove($this->milk, $this->checkId($this->milk, 0), false)->assertOk()
            ->assertJsonPath('data.id', $this->milk->id)
            ->assertJsonPath('data.is_checked', false)
            ->assertJsonPath('data.last_checked_at', null)
            ->assertJsonPath('data.previous_checked_at', null)
            ->assertJsonPath('data.purchase_interval_days', null);

        $this->assertSame([], $this->times($this->milk));
        $milk = $this->milk->refresh();
        $this->assertNull($milk->checked_by);
        $this->assertNull($milk->previous_checked_by);
        $this->assertNull($milk->deleted_at);
        // 補って出す履歴（最後のチェック）も残らないので、読み直しても戻らない
        $this->actingAsUser($this->owner)->getJson("/api/lists/{$this->list->id}")->assertOk()
            ->assertJsonPath('data.items.0.last_checked_at', null)
            ->assertJsonPath('data.items.0.purchase_interval_days', null);
    }

    public function test_チェック済みの最後の1件を取り消すと、チェックも前回も空になる(): void
    {
        $this->check($this->milk);
        $this->at('2026-12-01 09:10:00');

        $this->remove($this->milk, $this->checkId($this->milk, 0), true)->assertOk()
            ->assertJsonPath('data.is_checked', false)
            ->assertJsonPath('data.last_checked_at', null)
            ->assertJsonPath('data.previous_checked_at', null);
        $this->assertSame(0, PackingListItemCheck::count());
    }

    public function test_同じ日・同じ秒の履歴も、番号で選んだ1件だけを消す(): void
    {
        $this->check($this->milk);
        // 同じ秒のうちに、見出しから外してもう一度付ける（まとめて外したときは、時間に関係なく記録を残す）
        $bulk = fn (bool $checked) => $this->actingAsUser($this->owner)
            ->patchJson("/api/lists/{$this->list->id}/items/checks", ['item_ids' => [$this->milk->id], 'is_checked' => $checked])->assertOk();
        $bulk(false);
        $bulk(true);
        $this->at('2026-12-01 15:00:00');
        $bulk(false);
        $bulk(true);
        $this->assertSame(['12-01 15:00', '12-01 09:00', '12-01 09:00'], $this->times($this->milk));
        [$afternoon, $second, $first] = $this->milk->checks()->orderByDesc('checked_at')->orderByDesc('id')->pluck('id')->all();
        $this->at('2026-12-01 18:00:00');

        // 同じ秒の2件のうち、後から記録したほうだけを消す
        $this->remove($this->milk, $second, false)->assertOk()
            ->assertJsonPath('data.is_checked', true)
            ->assertJsonPath('data.last_checked_at', '2026-12-01T06:00:00.000000Z')
            ->assertJsonPath('data.previous_checked_at', '2026-12-01T00:00:00.000000Z');
        $this->assertSame([$afternoon, $first], $this->milk->checks()->orderByDesc('checked_at')->orderByDesc('id')->pluck('id')->all());

        // 同じ日の残りを1件消しても、もう1件は残る
        $this->remove($this->milk, $first, false)->assertOk()->assertJsonPath('data.previous_checked_at', null);
        $this->assertSame([$afternoon], $this->milk->checks()->pluck('id')->all());
    }

    public function test_取り消した直後・履歴を消した直後のチェックは、新しい購入として記録する(): void
    {
        $this->checkOn($this->milk, '2026-12-21 18:20:00', '2026-12-25 14:32:00');
        $this->at('2026-12-25 14:40:00');
        $this->remove($this->milk, $this->checkId($this->milk, 0), true)->assertOk();

        // 取り消してすぐ付け直す：外して1分以内の付け直し（D-245）とはみなさず、新しく記録する
        $this->at('2026-12-25 14:40:20');
        $this->check($this->milk);
        $this->assertSame(['12-25 14:40', '12-21 18:20'], $this->times($this->milk));

        // 1件ずつ外した直後（外した時刻を覚えている）に最新の履歴を消したときも同じ
        $this->at('2026-12-26 10:00:00');
        $this->check($this->milk, false);
        $this->at('2026-12-26 10:00:10');
        $this->remove($this->milk, $this->checkId($this->milk, 0), false)->assertOk();
        $this->at('2026-12-26 10:00:30');
        $this->check($this->milk);

        $this->assertSame(['12-26 10:00', '12-21 18:20'], $this->times($this->milk));
        $this->assertSame('12-26 10:00', $this->tokyo($this->milk->refresh()->last_checked_at));
    }

    public function test_消した履歴は、1分以内の押し間違いの戻しでも戻らない(): void
    {
        $this->checkOn($this->milk, '2026-12-13 12:10:00', '2026-12-17 17:35:00', '2026-12-21 18:20:00');
        $this->at('2026-12-25 14:32:00');
        $this->check($this->milk, false);
        $this->at('2026-12-25 14:40:00');
        $this->check($this->milk);

        // 付けた直後に、1つ前（12/21）の履歴を消す
        $this->at('2026-12-25 14:40:10');
        $this->remove($this->milk, $this->checkId($this->milk, 1), false)->assertOk()
            ->assertJsonPath('data.previous_checked_at', '2026-12-17T08:35:00.000000Z');

        // 1分以内に外す（押し間違いとして、付ける前へ戻す）：消した 12/21 ではなく 12/17 へ戻る
        $this->at('2026-12-25 14:40:30');
        $this->check($this->milk, false);

        $milk = $this->milk->refresh();
        $this->assertSame('12-17 17:35', $this->tokyo($milk->last_checked_at));
        $this->assertSame('12-13 12:10', $this->tokyo($milk->previous_checked_at));
        $this->assertSame(['12-17 17:35', '12-13 12:10'], $this->times($this->milk));
    }

    public function test_「いつもの」から戻した後に履歴を消しても、「元に戻す」で消した履歴は戻らない(): void
    {
        $this->checkOn($this->milk, '2026-12-21 18:20:00', '2026-12-25 14:32:00');
        $this->checkOn($this->egg, '2026-12-25 14:32:00');
        $this->at('2026-12-26 08:00:00');
        // 名前を変えた人（edited_by）が本人の項目だけ、「元に戻す」を受け付ける
        PackingListItem::whereKey([$this->milk->id, $this->egg->id])->update(['edited_by' => $this->owner->id]);
        $reuse = fn () => $this->actingAsUser($this->owner)->postJson("/api/lists/{$this->list->id}/items/bulk", [
            'saved_item_ids' => [], 'item_ids' => [$this->milk->id, $this->egg->id], 'base_revision' => 3,
        ])->assertCreated();
        $reuse();

        $this->remove($this->milk, $this->checkId($this->milk, 0), false)->assertOk();
        $this->remove($this->egg, $this->checkId($this->egg, 0), false)->assertOk();

        // 牛乳：前の履歴が残っているので、チェックだけ戻る。消した 12/25 は戻らず、新しい記録も足さない
        $this->actingAsUser($this->owner)->patchJson("/api/items/{$this->milk->id}", ['is_checked' => true, 'undo_reuse' => true])
            ->assertOk()->assertJsonPath('data.is_checked', true)
            ->assertJsonPath('data.last_checked_at', '2026-12-21T09:20:00.000000Z');
        $this->assertSame(['12-21 18:20'], $this->times($this->milk));

        // 卵：履歴がなくなったので、チェックは付けない（一度もチェックしていない項目と同じ、D-272）
        $this->actingAsUser($this->owner)->patchJson("/api/items/{$this->egg->id}", ['is_checked' => true, 'undo_reuse' => true])
            ->assertOk()->assertJsonPath('data.is_checked', false)->assertJsonPath('data.last_checked_at', null);
        $this->assertSame([], $this->times($this->egg));
    }

    public function test_古い画面から「いつもの」で戻しても、取り消した後の記録を変えない(): void
    {
        $this->checkOn($this->milk, '2026-12-21 18:20:00', '2026-12-25 14:32:00');
        $this->at('2026-12-26 08:00:00');
        $this->remove($this->milk, $this->checkId($this->milk, 0), true)->assertOk();

        // 取り消す前の画面が見ていた前回（12/25）を添えて戻す（D-280）
        $this->actingAsUser($this->owner)->postJson("/api/lists/{$this->list->id}/items/bulk", [
            'saved_item_ids' => [], 'item_ids' => [$this->milk->id], 'base_revision' => 3,
            'item_last_checked_ats' => ['2026-12-25T05:32:00.000000Z'],
        ])->assertCreated()->assertJsonPath('data.unchecked_items.0.is_checked', false)
            ->assertJsonPath('data.unchecked_items.0.last_checked_at', '2026-12-21T09:20:00.000000Z');

        $this->assertSame(['12-21 18:20'], $this->times($this->milk));
    }

    public function test_共同編集では、今のメンバーのほかの人が付けた履歴だけは消せない(): void
    {
        $membership = $this->list->members()->create(['user_id' => $this->member->id]);
        $this->checkOn($this->milk, '2026-12-17 17:35:00');
        $this->at('2026-12-21 18:00:00');
        $this->check($this->milk, false, $this->member);
        $this->at('2026-12-21 18:20:00');
        $this->check($this->milk, true, $this->member);
        $this->at('2026-12-22 08:00:00');
        [$members, $owners] = [$this->checkId($this->milk, 0), $this->checkId($this->milk, 1)];

        // 消せるかは、見ている人ごとに返す（利用者のIDは返さない）
        $this->history($this->milk)->assertOk()->assertJsonPath('data.*.can_delete', [false, true])
            ->assertJsonPath('data.*.id', [$members, $owners]);
        $this->history($this->milk, $this->member)->assertOk()->assertJsonPath('data.*.can_delete', [true, false]);

        // 所有者も、メンバーのチェックは取り消せない。メンバーも、所有者の履歴は消せない
        $this->remove($this->milk, $members, true)->assertStatus(422)
            ->assertJsonPath('errors._form.0', 'ほかのメンバーのチェックは削除できません。');
        $this->remove($this->milk, $owners, false, $this->member)->assertStatus(422)
            ->assertJsonPath('errors._form.0', 'ほかのメンバーのチェックは削除できません。');
        $this->assertSame(2, $this->milk->checks()->count());
        $this->assertTrue($this->milk->refresh()->is_checked);

        // 自分の分は消せる。メンバーが自分の最新のチェックを取り消すと、前回は所有者のチェックへ戻る
        $this->remove($this->milk, $members, true, $this->member)->assertOk()
            ->assertJsonPath('data.is_checked', false)
            ->assertJsonPath('data.last_checked_at', '2026-12-17T08:35:00.000000Z')
            ->assertJsonPath('data.checked_by.display_name', 'おかあさん');
        $this->assertSame($this->owner->id, $this->milk->refresh()->checked_by);

        // 抜けた人の履歴は、今の所有者・メンバーの誰でも消せる
        $this->check($this->milk, true, $this->member);
        $left = $this->checkId($this->milk, 0);
        $other = User::factory()->create();
        $this->list->members()->create(['user_id' => $other->id]);
        $membership->delete();
        $this->history($this->milk, $other)->assertOk()->assertJsonPath('data.*.can_delete', [true, false]);
        $this->remove($this->milk, $left, true, $other)->assertOk()->assertJsonPath('data.is_checked', false);

        // 退会した人（付けた人が空）の履歴も消せる
        $this->check($this->milk, true, $other);
        $gone = $this->checkId($this->milk, 0);
        $other->delete();
        $this->list->members()->create(['user_id' => User::factory()->create()->id]);
        $this->assertNull(PackingListItemCheck::findOrFail($gone)->checked_by);
        $this->remove($this->milk, $gone, true)->assertOk();
        $this->assertSame([$owners], $this->milk->checks()->pluck('id')->all());
    }

    public function test_個人のリストに戻った後は、所有者がすべての履歴を消せる(): void
    {
        $this->list->members()->create(['user_id' => $this->member->id]);
        $this->check($this->milk, true, $this->member);
        $this->list->members()->delete();

        $this->history($this->milk)->assertOk()->assertJsonPath('data.*.can_delete', [true]);
        $this->remove($this->milk, $this->checkId($this->milk, 0), true)->assertOk()->assertJsonPath('data.is_checked', false);
        // 外された人は、もう消せない（リストが見えない）
        $this->check($this->milk);
        $this->remove($this->milk, $this->checkId($this->milk, 0), true, $this->member)->assertNotFound();
    }

    public function test_ほかのメンバーが後からチェックしていたら、古い画面からの取り消しでそのチェックを外さない(): void
    {
        $this->list->members()->create(['user_id' => $this->member->id]);
        // 夫（所有者）がチェックし、履歴を開く
        $this->checkOn($this->milk, '2026-12-21 18:20:00');
        $husbands = $this->checkId($this->milk, 0);
        // 妻（メンバー）が外して、新しくチェックする（外して1分以内の付け直しは前の記録を残すので、間を空ける。D-245）
        $this->at('2026-12-25 14:20:00');
        $this->check($this->milk, false, $this->member);
        $this->at('2026-12-25 14:32:00');
        $this->check($this->milk, true, $this->member);

        // 夫が古い画面から「チェックを取り消す」：夫の履歴だけを消し、妻のチェックは外さない
        $this->at('2026-12-25 14:33:00');
        $this->remove($this->milk, $husbands, true)->assertOk()
            ->assertJsonPath('data.is_checked', true)
            ->assertJsonPath('data.last_checked_at', '2026-12-25T05:32:00.000000Z')
            ->assertJsonPath('data.checked_by.display_name', 'たろう')
            ->assertJsonPath('data.previous_checked_at', null);
        $this->assertSame(['12-25 14:32'], $this->times($this->milk));
    }

    public function test_「履歴を削除」では、最新でチェック済みの履歴を消さず、チェックも外さない(): void
    {
        $this->checkOn($this->milk, '2026-12-21 18:20:00', '2026-12-25 14:32:00');
        $this->at('2026-12-26 08:00:00');

        // 古い画面では外れていた項目が、今はチェック済み
        $this->remove($this->milk, $this->checkId($this->milk, 0), false)->assertStatus(422)
            ->assertJsonPath('code', 'validation_error')
            ->assertJsonPath('errors.uncheck.0', 'チェックの状態が変わりました。もう一度操作してください。');

        $this->assertTrue($this->milk->refresh()->is_checked);
        $this->assertSame(['12-25 14:32', '12-21 18:20'], $this->times($this->milk));
    }

    public function test_二重の削除・ほかの項目やリストの履歴・削除した項目は404で、ほかの履歴を消さない(): void
    {
        $this->checkOn($this->milk, '2026-12-17 17:35:00', '2026-12-21 18:20:00', '2026-12-25 14:32:00');
        $this->checkOn($this->egg, '2026-12-25 14:32:00');
        $this->at('2026-12-26 08:00:00');
        $target = $this->checkId($this->milk, 1);

        // 別の端末で先に消した履歴を、もう一度消す
        $this->remove($this->milk, $target, false)->assertOk();
        $this->remove($this->milk, $target, false)->assertNotFound()->assertJsonPath('code', 'not_found');
        $this->assertSame(['12-25 14:32', '12-17 17:35'], $this->times($this->milk));

        // ほかの項目の履歴の番号・ないもの
        $this->remove($this->milk, $this->checkId($this->egg, 0), true)->assertNotFound();
        $this->remove($this->milk, 999999, false)->assertNotFound();
        // ほかのリストの項目の履歴の番号を、自分の項目のURLで指定する
        $others = PackingList::factory()->for($this->member)->create();
        $bread = $this->item('パン', 1, $others);
        $this->check($bread, true, $this->member);
        $this->remove($this->milk, $this->checkId($bread, 0), true)->assertNotFound();
        // ほかの人のリストの項目（D-43）
        $this->remove($bread, $this->checkId($bread, 0), true)->assertNotFound();
        $this->assertSame(1, $bread->checks()->count());
        $this->assertSame(1, $this->egg->checks()->count());

        // 別の端末で項目を削除した後
        $this->actingAsUser($this->owner)->deleteJson("/api/items/{$this->egg->id}")->assertOk();
        $this->remove($this->egg, $this->checkId($this->egg, 0), true)->assertNotFound();
        $this->assertSame(1, $this->egg->checks()->count());
    }

    public function test_ほかのメンバーの自分だけの項目の履歴は404(): void
    {
        $this->list->members()->create(['user_id' => $this->member->id]);
        $group = PackingListGroup::factory()->for($this->list)->create(['private_user_id' => $this->member->id]);
        $secret = $this->item('ないしょ', 3);
        $secret->forceFill(['group_id' => $group->id])->save();
        $this->check($secret, true, $this->member);

        $this->remove($secret, $this->checkId($secret, 0), true)->assertNotFound();
        $this->remove($secret, $this->checkId($secret, 0), true, $this->member)->assertOk();
    }

    public function test_uncheck_は真偽値だけを受け取り、未定義の項目は断る(): void
    {
        $this->check($this->milk);
        $id = $this->checkId($this->milk, 0);
        $url = "/api/items/{$this->milk->id}/check-history/{$id}";
        $message = 'チェック状態が正しくありません。もう一度操作してください。';

        foreach ([[], ['uncheck' => null], ['uncheck' => 'true'], ['uncheck' => 1], ['uncheck' => []]] as $body) {
            $this->actingAsUser($this->owner)->deleteJson($url, $body)->assertStatus(422)
                ->assertJsonPath('code', 'validation_error')->assertJsonPath('errors.uncheck.0', $message);
        }
        $this->actingAsUser($this->owner)->deleteJson($url, ['uncheck' => true, 'is_checked' => false])->assertStatus(422)
            ->assertJsonPath('errors.is_checked.0', 'この項目は送信できません。');
        // 数字でない番号は、ないものと同じ
        $this->actingAsUser($this->owner)->deleteJson("/api/items/{$this->milk->id}/check-history/abc", ['uncheck' => true])->assertNotFound();

        $this->assertSame(1, PackingListItemCheck::count());
        $this->assertTrue($this->milk->refresh()->is_checked);
    }

    public function test_履歴の行がない前のチェックも、消す前に行として残してから入れ直す(): void
    {
        // すべての項目で記録を始める（D-264）前のチェック：日時だけがあり、1つ前の行がない
        $this->milk->forceFill([
            'is_checked' => true,
            'last_checked_at' => Carbon::parse('2026-12-25 14:32:00'), 'checked_by' => $this->owner->id,
            'previous_checked_at' => Carbon::parse('2026-12-21 18:20:00'), 'previous_checked_by' => $this->owner->id,
        ])->save();
        $latest = PackingListItemCheck::forceCreate([
            'packing_list_item_id' => $this->milk->id, 'checked_at' => Carbon::parse('2026-12-25 14:32:00'), 'checked_by' => $this->owner->id,
        ]);
        $this->at('2026-12-26 08:00:00');

        $this->remove($this->milk, $latest->id, true)->assertOk()
            ->assertJsonPath('data.is_checked', false)
            ->assertJsonPath('data.last_checked_at', '2026-12-21T09:20:00.000000Z')
            ->assertJsonPath('data.previous_checked_at', null);
        $this->assertSame(['12-21 18:20'], $this->times($this->milk));
    }

    public function test_公開時に、履歴の行がないチェックを行として補う(): void
    {
        $this->milk->forceFill([
            'is_checked' => true,
            'last_checked_at' => Carbon::parse('2026-12-25 14:32:00'), 'checked_by' => $this->owner->id,
            'previous_checked_at' => Carbon::parse('2026-12-21 18:20:00'), 'previous_checked_by' => null,
        ])->save();
        // 行のない最後のチェックは、補って出すが消せない
        $this->history($this->milk)->assertOk()->assertJsonPath('data.*.id', [null])->assertJsonPath('data.*.can_delete', [false]);
        // 記録がそろっている項目・一度もチェックしていない項目は変えない
        $this->checkOn($this->egg, '2026-12-17 17:35:00', '2026-12-21 18:20:00');
        $bread = $this->item('パン', 3);
        $eggs = $this->egg->checks()->orderBy('id')->pluck('id')->all();

        $migration = require database_path('migrations/2026_12_27_105607_backfill_packing_list_item_checks.php');
        $migration->up();
        // もう一度流しても増えない
        $migration->up();

        $this->assertSame(['12-25 14:32', '12-21 18:20'], $this->times($this->milk));
        $this->history($this->milk)->assertOk()->assertJsonPath('data.*.can_delete', [true, true]);
        $this->assertSame([$this->owner->id, null], $this->milk->checks()->orderByDesc('checked_at')->pluck('checked_by')->all());
        $this->assertSame($eggs, $this->egg->checks()->orderBy('id')->pluck('id')->all());
        $this->assertSame(0, $bread->checks()->count());
    }

    public function test_貼り付けでチェック済みで足した項目も、履歴に残して消せる(): void
    {
        $response = $this->actingAsUser($this->owner)->postJson("/api/lists/{$this->list->id}/items/paste", [
            'items' => [['name' => 'パン', 'is_checked' => true], ['name' => 'バター', 'is_checked' => false]],
            'groups' => [],
        ])->assertStatus(201);
        $bread = PackingListItem::findOrFail($response->json('data.items.0.id'));

        $this->assertSame(1, PackingListItemCheck::count());
        $this->history($bread)->assertOk()->assertJsonPath('data.0.can_delete', true);
        $this->remove($bread, $this->checkId($bread, 0), true)->assertOk()
            ->assertJsonPath('data.is_checked', false)->assertJsonPath('data.last_checked_at', null);
    }

    public function test_10件の上限の近くで消しても、古い履歴は戻らず、次のチェックで足す(): void
    {
        $days = array_map(fn (int $day) => sprintf('2026-12-%02d 09:00:00', $day), range(1, 11));
        $this->checkOn($this->milk, ...$days);
        $this->assertSame(10, $this->milk->checks()->count());
        $this->at('2026-12-12 09:00:00');

        $this->remove($this->milk, $this->checkId($this->milk, 4), false)->assertOk();
        // 上限で消えていた 12/1 は戻らない
        $this->assertSame(9, $this->milk->checks()->count());
        $this->assertSame('12-02 09:00', last($this->times($this->milk)));

        $this->check($this->milk, false);
        $this->at('2026-12-13 09:00:00');
        $this->check($this->milk);
        $this->assertSame(10, $this->milk->checks()->count());
        $this->assertSame('12-13 09:00', $this->times($this->milk)[0]);
    }

    public function test_買い物以外のリスト・非表示の項目でも消せて、購入間隔は返さない(): void
    {
        $trip = PackingList::factory()->for($this->owner)->create(['category_id' => $this->categoryId('旅行・お泊まり')]);
        $towel = $this->item('タオル', 1, $trip);
        $this->checkOn($towel, '2026-12-17 09:00:00', '2026-12-21 09:00:00', '2026-12-25 09:00:00');
        $towel->forceFill(['is_hidden' => true])->save();
        $this->at('2026-12-26 08:00:00');

        $this->remove($towel, $this->checkId($towel, 0), true)->assertOk()
            ->assertJsonPath('data.is_checked', false)
            ->assertJsonPath('data.is_hidden', true)
            ->assertJsonPath('data.last_checked_at', '2026-12-21T00:00:00.000000Z')
            ->assertJsonPath('data.purchase_interval_days', null);
    }

    public function test_メンバーがいるリストでは、消したことをほかのメンバーへ知らせる(): void
    {
        $this->list->members()->create(['user_id' => $this->member->id]);
        $this->checkOn($this->milk, '2026-12-21 18:20:00');
        $this->at('2026-12-22 08:00:00');
        $this->mock(ListChangeNotifier::class, fn ($mock) => $mock->shouldReceive('notify')->once()->with($this->list->id, null));

        $this->remove($this->milk, $this->checkId($this->milk, 0), true)->assertOk();
    }
}
