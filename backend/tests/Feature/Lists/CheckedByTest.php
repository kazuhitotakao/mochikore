<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\PackingListItem;
use App\Models\PackingListMember;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Testing\TestResponse;

/**
 * 共同編集のリストで、チェックした人の表示名を返す（D-130、API-07・11・13・37）。前回の日付と組で、外しても残す。
 */
class CheckedByTest extends ListApiTestCase
{
    private User $owner;

    private User $member;

    /**
     * D-266：応答の形（表示名と、このリストの人たちの中で決まる色の番号）
     *
     * @var array{display_name: string, color: int}
     */
    private array $mother;

    /** @var array{display_name: string, color: int} */
    private array $taro;

    private PackingList $list;

    private PackingListItem $milk;

    private PackingListItem $egg;

    protected function setUp(): void
    {
        parent::setUp();

        $this->owner = User::factory()->create(['display_name' => 'おかあさん']);
        $this->member = User::factory()->create(['display_name' => 'たろう', 'password' => 'Password1!']);
        [$this->mother, $this->taro] = $this->memberNames($this->owner, $this->member);
        $this->list = PackingList::factory()->for($this->owner)->create();
        $this->milk = PackingListItem::factory()->for($this->list)->create(['name' => '牛乳', 'sort_order' => 1]);
        $this->egg = PackingListItem::factory()->for($this->list)->create(['name' => '卵', 'sort_order' => 2]);
        $this->addMember($this->member);
    }

    /**
     * 1つのテストの中で所有者・メンバーを入れ替えて送るので、前の人のログインを残さない。
     */
    protected function actingAsUser(User $user): static
    {
        $this->app['auth']->forgetGuards();

        return parent::actingAsUser($user);
    }

    private function addMember(User $user, ?PackingList $list = null): PackingListMember
    {
        return ($list ?? $this->list)->members()->create(['user_id' => $user->id]);
    }

    private function check(User $user, PackingListItem $item, bool $checked = true): void
    {
        $this->actingAsUser($user)->patchJson("/api/items/{$item->id}", ['is_checked' => $checked])->assertOk();
    }

    /**
     * @return array<string, mixed> 持ち物の名前ごとの checked_by
     */
    private function checkers(User $viewer, ?PackingList $list = null): array
    {
        $items = $this->actingAsUser($viewer)->getJson('/api/lists/'.($list ?? $this->list)->id)->assertOk()->json('data.items');

        return collect($items)->pluck('checked_by', 'name')->all();
    }

    private function bulkCheck(User $user, bool $checked): TestResponse
    {
        return $this->actingAsUser($user)
            ->patchJson("/api/lists/{$this->list->id}/items/checks", ['item_ids' => [$this->milk->id, $this->egg->id], 'is_checked' => $checked])
            ->assertOk();
    }

    public function test_共同編集のリストで、チェックした人の表示名を自分の分も返す(): void
    {
        $this->check($this->member, $this->milk);

        $this->assertSame($this->member->id, $this->milk->fresh()->checked_by);
        $this->assertSame([
            '牛乳' => $this->taro,
            '卵' => null,
        ], $this->checkers($this->owner));
        // 自分がチェックした分も、ほかの人と同じ表示名で返す（利用者の指示、2026-11-29）
        $this->assertSame($this->taro, $this->checkers($this->member)['牛乳']);

        // 所有者のチェックも、メンバーには所有者の表示名で返す
        $this->check($this->owner, $this->egg);
        $this->assertSame($this->mother, $this->checkers($this->member)['卵']);
    }

    public function test_チェックを変える応答にも、チェックした人を返す(): void
    {
        // API-11：付けた直後から、自分の表示名を出せる
        $this->actingAsUser($this->member)
            ->patchJson("/api/items/{$this->milk->id}", ['is_checked' => true])
            ->assertOk()
            ->assertJsonPath('data.checked_by', $this->taro);

        // API-37：今回付けた持ち物は付けた人、付いていた持ち物は前の人のまま返す
        $this->bulkCheck($this->owner, true)
            ->assertJsonPath('data.0.checked_by', $this->taro)
            ->assertJsonPath('data.1.checked_by', $this->mother);

        // 項目を足す応答（API-10）は、足した人（D-223）と一緒に返す。足したばかりなのでチェックした人はいない
        $this->actingAsUser($this->owner)
            ->postJson("/api/lists/{$this->list->id}/items", ['name' => 'パン'])
            ->assertCreated()
            ->assertJsonPath('data.checked_by', null);

        // チェックも名前も変えない応答（API-25）には返さず、画面が前の値を残す
        $this->actingAsUser($this->owner)->deleteJson("/api/items/{$this->egg->id}")->assertOk();
        $this->actingAsUser($this->owner)
            ->postJson("/api/items/{$this->egg->id}/restore")
            ->assertOk()
            ->assertJsonMissingPath('data.checked_by')
            ->assertJsonMissingPath('data.edited_by');
    }

    public function test_同じ状態の送り直しと名前の変更では、チェックした人を変えない(): void
    {
        $this->check($this->member, $this->milk);

        $this->check($this->owner, $this->milk);
        $this->actingAsUser($this->owner)->patchJson("/api/items/{$this->milk->id}", ['name' => '低脂肪乳'])->assertOk();

        $this->assertSame($this->member->id, $this->milk->fresh()->checked_by);
        $this->assertSame($this->taro, $this->checkers($this->owner)['低脂肪乳']);
    }

    public function test_まとめて外しても、チェックした人は前回の日付と一緒に残る(): void
    {
        // API-37：まとめて付けると今回付けた持ち物だけ付けた人になり、付いていた持ち物は前の人のまま
        $this->check($this->member, $this->egg);
        $this->bulkCheck($this->owner, true);
        $this->assertSame($this->owner->id, $this->milk->fresh()->checked_by);
        $this->assertSame($this->member->id, $this->egg->fresh()->checked_by);

        // API-37：まとめて外しても、付けてからの時間に関係なく残る（D-122 の前回の日付と同じ）
        $this->bulkCheck($this->owner, false)
            ->assertJsonPath('data.0.checked_by', $this->mother)
            ->assertJsonPath('data.1.checked_by', $this->taro);
        $this->assertSame([
            '牛乳' => $this->mother,
            '卵' => $this->taro,
        ], $this->checkers($this->member));

        // API-13：チェックを全部外しても残る
        $this->check($this->member, $this->milk);
        $this->actingAsUser($this->owner)->postJson("/api/lists/{$this->list->id}/reset-checks")->assertNoContent();
        $this->assertFalse($this->milk->fresh()->is_checked);
        $this->assertSame($this->taro, $this->checkers($this->owner)['牛乳']);
    }

    public function test_1件ずつ外したときは、1分以内なら付ける前の人に戻し、過ぎたら残す(): void
    {
        $this->travelTo(Carbon::parse('2026-11-29 10:00:00'));
        $this->check($this->owner, $this->milk);
        $this->travel(5)->minutes();
        $this->check($this->owner, $this->milk, false);

        // 別の人が付けて、1分以内に外した：押し間違いとして、前回の日付と一緒に付ける前の人へ戻す
        $this->travelTo(Carbon::parse('2026-11-29 12:00:00'));
        $this->check($this->member, $this->milk);
        $this->travel(30)->seconds();
        $this->actingAsUser($this->member)
            ->patchJson("/api/items/{$this->milk->id}", ['is_checked' => false])
            ->assertOk()
            ->assertJsonPath('data.checked_by', $this->mother);
        $milk = $this->milk->fresh();
        $this->assertSame('2026-11-29 10:00:00', $milk->last_checked_at->format('Y-m-d H:i:s'));
        $this->assertSame($this->owner->id, $milk->checked_by);
        $this->assertNull($milk->previous_checked_by);

        // 1分を過ぎてから外したら、付けた人を残す
        $this->check($this->member, $this->milk);
        $this->travel(2)->minutes();
        $this->check($this->owner, $this->milk, false);
        $this->assertSame($this->member->id, $this->milk->fresh()->checked_by);
        $this->assertSame($this->taro, $this->checkers($this->owner)['牛乳']);
    }

    public function test_個人用のリストと、今のメンバーでない人のチェックには返さない(): void
    {
        // メンバーのいないリストでは、自分のチェックも返さない
        $personal = PackingList::factory()->for($this->owner)->create();
        $bread = PackingListItem::factory()->for($personal)->create(['name' => 'パン']);
        $this->check($this->owner, $bread);
        $this->assertSame($this->owner->id, $bread->fresh()->checked_by);
        $this->assertSame(['パン' => null], $this->checkers($this->owner, $personal));

        // 外されたメンバーのチェックは、ほかのメンバーが残っていても返さない
        $other = User::factory()->create(['display_name' => 'はなこ']);
        $this->addMember($other);
        $this->check($this->member, $this->milk);
        $membership = $this->list->members()->where('user_id', $this->member->id)->firstOrFail();
        $this->actingAsUser($this->owner)->deleteJson("/api/lists/{$this->list->id}/members/{$membership->id}")->assertNoContent();

        $this->assertTrue($this->milk->fresh()->is_checked);
        $this->assertNull($this->checkers($this->owner)['牛乳']);
        $this->assertNull($this->checkers($other)['牛乳']);
    }

    public function test_チェックした人が退会しても、チェックは残る(): void
    {
        $this->check($this->member, $this->milk);

        $this->actingAsUser($this->member)->deleteJson('/api/me', ['password' => 'Password1!'])->assertNoContent();

        $milk = $this->milk->fresh();
        $this->assertTrue($milk->is_checked);
        $this->assertNull($milk->checked_by);
    }

    public function test_公開リスト・限定公開のリンクには返さず、複製には写さない(): void
    {
        $this->check($this->member, $this->milk);

        // API-50：複製はチェックを外して写すので、チェックした人も写さない
        $copyId = $this->actingAsUser($this->owner)
            ->postJson("/api/lists/{$this->list->id}/duplicate", ['title' => '来週の買い物'])
            ->assertCreated()
            ->json('data.id');
        $this->assertSame(0, PackingListItem::where('packing_list_id', $copyId)->whereNotNull('checked_by')->count());

        // 公開・限定公開は共同編集と同時に使えないので、所有者がチェックした個人用のリストで確かめる
        $public = $this->publish(PackingList::factory()->for($this->owner)->create(['share_token' => str_repeat('a', 32)]));
        $item = PackingListItem::factory()->for($public)->create();
        $this->check($this->owner, $item);

        $this->getJson("/api/public/lists/{$this->publicId($public)}")->assertOk()->assertJsonMissingPath('data.items.0.checked_by');
        $this->getJson('/api/shared/lists/'.str_repeat('a', 32))->assertOk()->assertJsonMissingPath('data.items.0.checked_by');
    }
}
