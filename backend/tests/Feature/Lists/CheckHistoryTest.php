<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use App\Models\PackingListItemCheck;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Testing\TestResponse;

/**
 * D-249：繰り返し利用の項目のチェックの履歴（API-11・37 で記録し、API-91 で新しい順に10件まで読む）。
 */
class CheckHistoryTest extends ListApiTestCase
{
    private User $owner;

    private User $member;

    private PackingList $list;

    /** 繰り返し利用の項目 */
    private PackingListItem $milk;

    private PackingListItem $egg;

    /** 通常の項目 */
    private PackingListItem $tissue;

    protected function setUp(): void
    {
        parent::setUp();

        $this->at('2026-12-01 09:00:00');
        $this->owner = User::factory()->create(['display_name' => 'おかあさん']);
        $this->member = User::factory()->create(['display_name' => 'たろう']);
        $this->list = PackingList::factory()->for($this->owner)->create(['grouping_revision' => 3]);
        $this->milk = $this->item('牛乳', 1, true);
        $this->egg = $this->item('卵', 2, true);
        $this->tissue = $this->item('ティッシュ', 3, false);
    }

    /**
     * 1つのテストの中で所有者・メンバーを入れ替えて送るので、前の人のログインを残さない。
     */
    protected function actingAsUser(User $user): static
    {
        $this->app['auth']->forgetGuards();

        return parent::actingAsUser($user);
    }

    private function item(string $name, int $sortOrder, bool $repeating, ?PackingList $list = null): PackingListItem
    {
        return PackingListItem::factory()->for($list ?? $this->list)->create([
            'name' => $name, 'sort_order' => $sortOrder, 'is_repeating' => $repeating,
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

    private function check(PackingListItem $item, bool $checked = true, ?User $user = null): void
    {
        $this->actingAsUser($user ?? $this->owner)->patchJson("/api/items/{$item->id}", ['is_checked' => $checked])->assertOk();
    }

    private function history(PackingListItem $item, ?User $viewer = null): TestResponse
    {
        return $this->actingAsUser($viewer ?? $this->owner)->getJson("/api/items/{$item->id}/check-history");
    }

    /**
     * @return list<string> 新しい順の日時（日本時間の「12-01 09:00」の形）
     */
    private function times(PackingListItem $item, ?User $viewer = null): array
    {
        return collect($this->history($item, $viewer)->assertOk()->json('data'))
            ->map(fn (array $check) => Carbon::parse($check['checked_at'])->timezone('Asia/Tokyo')->format('m-d H:i'))
            ->all();
    }

    public function test_繰り返し利用の項目にチェックを付けるたびに、日時と付けた人を新しい順に返す(): void
    {
        $this->check($this->milk);
        $this->at('2026-12-03 18:30:00');
        $this->check($this->milk, false);
        $this->at('2026-12-05 07:15:00');
        $this->check($this->milk);

        $this->history($this->milk)->assertOk()->assertExactJson(['data' => [
            ['checked_at' => '2026-12-04T22:15:00.000000Z', 'checked_by' => null],
            ['checked_at' => '2026-12-01T00:00:00.000000Z', 'checked_by' => null],
        ]]);
        // 外しただけでは増えない。記録は項目ごと
        $this->assertSame(2, PackingListItemCheck::count());
        $this->assertSame([], $this->times($this->egg));
    }

    public function test_通常の項目は記録せず、まだチェックしていなければ空(): void
    {
        $this->assertSame([], $this->times($this->milk));

        $this->check($this->tissue);

        $this->assertSame(0, PackingListItemCheck::count());
        // 最後のチェックは、通常の項目でも1件として返す（繰り返し利用にしたときに出す、D-242）
        $this->assertSame(['12-01 09:00'], $this->times($this->tissue));
    }

    public function test_記録を始める前・繰り返し利用にする前の最後のチェックも出し、次のチェックで残す(): void
    {
        // 通常の項目のときに付けて、夜に外した
        $this->check($this->tissue);
        $this->at('2026-12-01 20:00:00');
        $this->check($this->tissue, false);
        $this->actingAsUser($this->owner)->patchJson("/api/items/{$this->tissue->id}", ['is_repeating' => true])->assertOk();

        $this->assertSame(['12-01 09:00'], $this->times($this->tissue));

        $this->at('2026-12-02 09:00:00');
        $this->check($this->tissue);

        $this->assertSame(['12-02 09:00', '12-01 09:00'], $this->times($this->tissue));
        $this->assertSame(2, $this->tissue->checks()->count());
    }

    public function test_付けて1分以内に外したら、そのチェックの記録を消す(): void
    {
        $this->check($this->milk);
        $this->at('2026-12-03 09:00:00');
        $this->check($this->milk, false);
        $this->at('2026-12-05 09:00:00');
        $this->check($this->milk);
        $this->assertSame(['12-05 09:00', '12-01 09:00'], $this->times($this->milk));

        // D-122：押し間違いとして前回（12/1）に戻す
        $this->at('2026-12-05 09:01:00');
        $this->check($this->milk, false);

        $this->assertSame(['12-01 09:00'], $this->times($this->milk));
    }

    public function test_外して1分以内に付け直しても増やさず、1分を過ぎたら新しく残す(): void
    {
        $this->check($this->milk);
        $this->at('2026-12-02 09:00:00');
        $this->check($this->milk, false);
        // D-245：外したのを取り消しただけ
        $this->at('2026-12-02 09:01:00');
        $this->check($this->milk);
        $this->assertSame(['12-01 09:00'], $this->times($this->milk));

        $this->check($this->milk, false);
        $this->at('2026-12-02 09:02:01');
        $this->check($this->milk);

        $this->assertSame(['12-02 09:02', '12-01 09:00'], $this->times($this->milk));
    }

    public function test_見出しからまとめて付けたときも、今回付けた繰り返し利用の項目だけを残す(): void
    {
        $this->check($this->egg);
        $this->at('2026-12-02 09:00:00');

        $this->actingAsUser($this->owner)
            ->patchJson("/api/lists/{$this->list->id}/items/checks", [
                'item_ids' => [$this->milk->id, $this->egg->id, $this->tissue->id], 'is_checked' => true,
            ])
            ->assertOk();

        $this->assertSame(['12-02 09:00'], $this->times($this->milk));
        // 卵は付いていたので、まとめて付けても記録を増やさない
        $this->assertSame(['12-01 09:00'], $this->times($this->egg));
        $this->assertSame(0, $this->tissue->checks()->count());
        // チェックだけなので、revision も一覧の順番も変えない（D-25）
        $this->assertSame(3, $this->list->fresh()->grouping_revision);

        // まとめて外して、まとめて付け直すと増える（D-245：まとめて外した後は新しいチェック）
        $this->at('2026-12-02 09:00:30');
        $body = ['item_ids' => [$this->milk->id], 'is_checked' => false];
        $this->actingAsUser($this->owner)->patchJson("/api/lists/{$this->list->id}/items/checks", $body)->assertOk();
        $this->actingAsUser($this->owner)->patchJson("/api/lists/{$this->list->id}/items/checks", [...$body, 'is_checked' => true])->assertOk();
        $this->assertSame(2, $this->milk->checks()->count());
    }

    public function test_新しい順に10件まで残し、古いものから消す(): void
    {
        for ($day = 1; $day <= 12; $day++) {
            $this->at(sprintf('2026-12-%02d 09:00:00', $day));
            $this->check($this->milk);
            $this->at(sprintf('2026-12-%02d 20:00:00', $day));
            $this->check($this->milk, false);
        }

        $times = $this->times($this->milk);
        $this->assertCount(10, $times);
        $this->assertSame('12-12 09:00', $times[0]);
        $this->assertSame('12-03 09:00', $times[9]);
        $this->assertSame(10, $this->milk->checks()->count());
    }

    public function test_共同編集のリストでは、今の所有者・メンバーの表示名を返す(): void
    {
        $membership = $this->list->members()->create(['user_id' => $this->member->id]);
        $this->check($this->milk, true, $this->member);
        $this->at('2026-12-02 09:00:00');
        $this->check($this->milk, false, $this->member);
        $this->at('2026-12-02 09:05:00');
        $this->check($this->milk);

        $this->history($this->milk, $this->member)->assertOk()
            ->assertJsonPath('data.*.checked_by', [['display_name' => 'おかあさん'], ['display_name' => 'たろう']]);

        // 抜けた人の表示名は返さない（D-130）。日時は残す。ほかのメンバーが残っているので共同編集のまま
        $this->list->members()->create(['user_id' => User::factory()->create()->id]);
        $membership->delete();
        $this->history($this->milk)->assertOk()
            ->assertJsonPath('data.*.checked_by', [['display_name' => 'おかあさん'], null]);

        // 共同編集を終えたリストでは、表示名を返さない（個人用のリストと同じ）
        $this->list->members()->delete();
        $this->history($this->milk)->assertOk()->assertJsonPath('data.*.checked_by', [null, null]);

        // 退会した人は付けた人を空にし、履歴は残す
        $this->member->delete();
        $this->assertNull($this->milk->checks()->orderBy('checked_at')->first()->checked_by);
        $this->assertSame(2, $this->milk->checks()->count());
    }

    public function test_所有者とメンバーだけが読め、ほかの人・ほかのメンバーの自分だけの項目は404(): void
    {
        $this->check($this->milk);
        $this->list->members()->create(['user_id' => $this->member->id]);

        $this->history($this->milk, $this->member)->assertOk()->assertJsonCount(1, 'data');
        $this->history($this->milk, User::factory()->create())->assertNotFound();
        $this->history($this->milk, User::factory()->unverified()->create())->assertForbidden();
        $this->forgetGuardsAndGet("/api/items/{$this->milk->id}/check-history")->assertUnauthorized();

        // D-236：ほかのメンバーの「自分だけ」のグループの項目は、あることも知らせない
        $private = PackingListGroup::factory()->for($this->list)->create(['name' => '自分の', 'private_user_id' => $this->owner->id]);
        $this->milk->forceFill(['group_id' => $private->id])->save();
        $this->history($this->milk, $this->member)->assertNotFound();
        $this->history($this->milk)->assertOk();

        // 削除した項目・ない項目も404
        $this->milk->delete();
        $this->history($this->milk)->assertNotFound();
        $this->actingAsUser($this->owner)->getJson('/api/items/999999/check-history')->assertNotFound();
    }

    public function test_移動では残し、複製では写さない(): void
    {
        $this->check($this->milk);
        $other = PackingList::factory()->for($this->owner)->create();

        $this->actingAsUser($this->owner)
            ->postJson("/api/lists/{$this->list->id}/items/move", ['item_ids' => [$this->milk->id], 'destination_list_id' => $other->id])
            ->assertOk();
        $this->assertSame(['12-01 09:00'], $this->times($this->milk->fresh()));

        $copy = $this->actingAsUser($this->owner)->postJson("/api/lists/{$other->id}/duplicate", ['title' => '牛乳のコピー'])->assertCreated()->json('data.id');
        $copied = PackingListItem::where('packing_list_id', $copy)->sole();
        $this->assertTrue($copied->is_repeating);
        $this->assertSame([], $this->times($copied));

        // 項目を完全に消すと一緒に消える
        $this->milk->forceDelete();
        $this->assertSame(0, PackingListItemCheck::count());
    }

    private function forgetGuardsAndGet(string $uri): TestResponse
    {
        $this->app['auth']->forgetGuards();

        return $this->flushHeaders()->getJson($uri);
    }
}
