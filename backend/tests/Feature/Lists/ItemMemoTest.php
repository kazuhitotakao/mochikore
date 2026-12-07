<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\PackingListItem;
use App\Models\PublicListItem;
use App\Models\User;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;

/**
 * 持ち物のメモ（F-39、D-141・V-33・C-03）。追加・編集と、公開の写し・コピー・取り込みでの扱い。
 */
class ItemMemoTest extends ListApiTestCase
{
    private User $user;

    private PackingList $list;

    protected function setUp(): void
    {
        parent::setUp();

        $this->user = User::factory()->create();
        $this->list = PackingList::factory()->for($this->user)->create(['grouping_revision' => 3, 'updated_at' => now()->subDay()]);
    }

    private function item(?string $memo = 'タイプC・1m'): PackingListItem
    {
        return PackingListItem::factory()->for($this->list)->create(['name' => '充電器', 'memo' => $memo, 'sort_order' => 1]);
    }

    public function test_追加で名前とメモを一緒に保存し、前後の空白を削って途中の改行をそろえる(): void
    {
        $this->actingAsUser($this->user)
            ->postJson("/api/lists/{$this->list->id}/items", ['name' => '充電器', 'memo' => " タイプC\r\n1m\r予備も \n"])
            ->assertCreated()
            ->assertJsonPath('data.name', '充電器')
            ->assertJsonPath('data.memo', "タイプC\n1m\n予備も");

        $this->assertSame("タイプC\n1m\n予備も", $this->list->items()->sole()->memo);
    }

    /**
     * @return array<string, array{array<string, mixed>}>
     */
    public static function emptyMemos(): array
    {
        return [
            '省略' => [[]],
            '空文字' => [['memo' => '']],
            '空白だけ' => [['memo' => " 　\r\n\t"]],
            'null' => [['memo' => null]],
        ];
    }

    /**
     * @param  array<string, mixed>  $body
     */
    #[DataProvider('emptyMemos')]
    public function test_追加でメモを入れなければメモなし(array $body): void
    {
        $this->actingAsUser($this->user)
            ->postJson("/api/lists/{$this->list->id}/items", ['name' => '充電器', ...$body])
            ->assertCreated()
            ->assertJsonPath('data.memo', null);

        $this->assertNull($this->list->items()->sole()->memo);
    }

    public function test_メモは改行をそろえた後で200文字まで(): void
    {
        // C-01：CRLF は1文字（LF）として数え、絵文字も1文字
        $memo = str_repeat('あ', 99)."\r\n".str_repeat('😀', 100);

        $this->actingAsUser($this->user)
            ->postJson("/api/lists/{$this->list->id}/items", ['name' => '充電器', 'memo' => $memo])
            ->assertCreated()
            ->assertJsonPath('data.memo', str_repeat('あ', 99)."\n".str_repeat('😀', 100));
    }

    /**
     * @return array<string, array{mixed, string}>
     */
    public static function invalidMemos(): array
    {
        return [
            '201文字' => [str_repeat('あ', 201), 'メモは200文字以内で入力してください。'],
            '数値' => [123, 'メモを文字で入力してください。'],
            '配列' => [['タイプC'], 'メモを文字で入力してください。'],
            '真偽値' => [true, 'メモを文字で入力してください。'],
        ];
    }

    #[DataProvider('invalidMemos')]
    public function test_追加のメモが正しくなければ422で、持ち物を作らない(mixed $memo, string $message): void
    {
        $this->actingAsUser($this->user)
            ->postJson("/api/lists/{$this->list->id}/items", ['name' => '充電器', 'memo' => $memo])
            ->assertUnprocessable()
            ->assertJsonPath('code', 'validation_error')
            ->assertJsonPath('errors.memo', [$message]);

        $this->assertSame(0, $this->list->items()->count());
        $this->assertSame(3, $this->list->fresh()->grouping_revision);
    }

    public function test_編集でメモだけを変えられ、リストを一覧の上に戻す(): void
    {
        $item = $this->item();

        $this->actingAsUser($this->user)
            ->patchJson("/api/items/{$item->id}", ['memo' => " タイプC\r\n2m "])
            ->assertOk()
            ->assertJsonPath('data.name', '充電器')
            ->assertJsonPath('data.memo', "タイプC\n2m");

        $list = $this->list->fresh();
        // D-24：メモも名前と同じく、変えたリストは一覧の上に戻る。構造は変えないので revision は増やさない
        $this->assertTrue($list->updated_at->isAfter(now()->subMinute()));
        $this->assertSame(3, $list->grouping_revision);
    }

    /**
     * @return array<string, array{mixed}>
     */
    public static function clearingMemos(): array
    {
        return [
            '空文字' => [''],
            '空白だけ' => ["　 \n"],
            'null' => [null],
        ];
    }

    #[DataProvider('clearingMemos')]
    public function test_編集で送った空欄・nullはメモを消す(mixed $memo): void
    {
        $item = $this->item();

        $this->actingAsUser($this->user)
            ->patchJson("/api/items/{$item->id}", ['name' => '充電器', 'memo' => $memo])
            ->assertOk()
            ->assertJsonPath('data.memo', null);

        $this->assertNull($item->fresh()->memo);
    }

    public function test_編集でメモを送らなければメモを変えない(): void
    {
        // C-03：省略した項目は変えない。名前の変更・チェックだけではメモは残る
        $item = $this->item();

        $this->actingAsUser($this->user)
            ->patchJson("/api/items/{$item->id}", ['name' => '急速充電器'])
            ->assertOk()
            ->assertJsonPath('data.memo', 'タイプC・1m');
        $this->actingAsUser($this->user)
            ->patchJson("/api/items/{$item->id}", ['is_checked' => true])
            ->assertOk()
            ->assertJsonPath('data.memo', 'タイプC・1m');

        $this->assertSame('タイプC・1m', $item->fresh()->memo);
    }

    public function test_メモが変わらない編集では、リストの更新日時を変えない(): void
    {
        $item = $this->item();
        $before = $this->list->fresh()->updated_at->toJSON();

        $this->actingAsUser($this->user)
            ->patchJson("/api/items/{$item->id}", ['memo' => ' タイプC・1m '])
            ->assertOk();

        $this->assertSame($before, $this->list->fresh()->updated_at->toJSON());
    }

    #[DataProvider('invalidMemos')]
    public function test_編集のメモが正しくなければ422で、何も変えない(mixed $memo, string $message): void
    {
        $item = $this->item();
        $before = $item->fresh()->getAttributes();

        $this->actingAsUser($this->user)
            ->patchJson("/api/items/{$item->id}", ['name' => '急速充電器', 'memo' => $memo])
            ->assertUnprocessable()
            ->assertJsonPath('errors.memo', [$message]);

        $this->assertSame($before, $item->fresh()->getAttributes());
    }

    public function test_共同編集のメンバーもメモを付けられる(): void
    {
        $member = User::factory()->create();
        $this->list->members()->create(['user_id' => $member->id]);
        $item = $this->item(null);

        $this->actingAsUser($member)
            ->patchJson("/api/items/{$item->id}", ['memo' => '低脂肪'])
            ->assertOk()
            ->assertJsonPath('data.memo', '低脂肪');
    }

    public function test_リストの内容とグループ整理の最新状態にメモを返す(): void
    {
        $item = $this->item();
        $plain = PackingListItem::factory()->for($this->list)->create(['name' => '靴下', 'sort_order' => 2]);

        $this->actingAsUser($this->user)->getJson("/api/lists/{$this->list->id}")
            ->assertOk()
            ->assertJsonPath('data.items.0.id', $item->id)
            ->assertJsonPath('data.items.0.memo', 'タイプC・1m')
            ->assertJsonPath('data.items.1.id', $plain->id)
            ->assertJsonPath('data.items.1.memo', null);
        // API-29 も同じ持ち物の形で返す（SC-09 は表示しない）
        $this->actingAsUser($this->user)->getJson("/api/lists/{$this->list->id}/grouping")
            ->assertOk()
            ->assertJsonPath('data.items.0.memo', 'タイプC・1m');
    }

    public function test_公開の写しにメモを入れ、公開した後に元のメモを変えても写しは変わらず、公開内容を更新すると変わる(): void
    {
        $item = $this->item();

        $this->actingAsUser($this->user)->postJson("/api/lists/{$this->list->id}/public-content")->assertCreated();
        $this->assertSame('タイプC・1m', PublicListItem::sole()->memo);

        // D-136：写しなので、元のメモを変えても・消しても公開内容は変わらない
        $this->actingAsUser($this->user)->patchJson("/api/items/{$item->id}", ['memo' => '2m'])->assertOk();
        $this->getJson("/api/public/lists/{$this->publicId($this->list)}")->assertOk()->assertJsonPath('data.items.0.memo', 'タイプC・1m');

        // API-73：公開内容を更新すると、今のメモに置き換わる
        $this->actingAsUser($this->user)->postJson("/api/lists/{$this->list->id}/public-content")->assertOk();
        $this->getJson("/api/public/lists/{$this->publicId($this->list)}")->assertOk()->assertJsonPath('data.items.0.memo', 'タイプC・1m');
    }

    public function test_限定公開のリンクは元のリストの今のメモを返す(): void
    {
        $item = $this->item();
        $token = Str::random(PackingList::SHARE_TOKEN_LENGTH);
        $this->list->forceFill(['share_token' => $token])->save();

        $this->getJson("/api/shared/lists/{$token}")->assertOk()->assertJsonPath('data.items.0.memo', 'タイプC・1m');

        $item->update(['memo' => null]);
        $this->getJson("/api/shared/lists/{$token}")->assertOk()->assertJsonPath('data.items.0.memo', null);
    }

    public function test_リストの複製・公開リストのコピー・限定公開のリンクからのコピーはメモも写す(): void
    {
        $this->item();
        $other = User::factory()->create();

        $duplicated = $this->actingAsUser($this->user)
            ->postJson("/api/lists/{$this->list->id}/duplicate", ['title' => '冬の旅行'])
            ->assertCreated()->json('data.id');
        $this->assertSame(['タイプC・1m'], PackingList::findOrFail($duplicated)->items()->pluck('memo')->all());

        // 公開リストのコピーは、公開した時点のメモ（D-136）
        $this->publish($this->list);
        $this->list->items()->update(['memo' => '公開した後のメモ']);
        $this->app['auth']->forgetGuards();
        $copied = $this->actingAsUser($other)->postJson("/api/public/lists/{$this->publicId($this->list)}/copy")->assertCreated()->json('data.id');
        $this->assertSame(['タイプC・1m'], PackingList::findOrFail($copied)->items()->pluck('memo')->all());

        // 限定公開のリンクは元のリストの今のメモ
        $token = Str::random(PackingList::SHARE_TOKEN_LENGTH);
        $this->list->forceFill(['share_token' => $token])->save();
        $shared = $this->actingAsUser($other)->postJson("/api/shared/lists/{$token}/copy")->assertCreated()->json('data.id');
        $this->assertSame(['公開した後のメモ'], PackingList::findOrFail($shared)->items()->pluck('memo')->all());
    }

    public function test_持ち物のコピー・移動・取り込みはメモも写す(): void
    {
        $item = $this->item();
        $target = PackingList::factory()->for($this->user)->create();

        $this->actingAsUser($this->user)->postJson("/api/lists/{$this->list->id}/items/copy", [
            'item_ids' => [$item->id], 'destination_list_id' => $target->id,
        ])->assertCreated();
        $this->assertSame(['タイプC・1m'], $target->items()->pluck('memo')->all());

        // 移動は同じ行を動かすので、メモもそのまま
        $this->actingAsUser($this->user)->postJson("/api/lists/{$this->list->id}/items/move", [
            'item_ids' => [$item->id], 'destination_list_id' => $target->id,
        ])->assertOk();
        $this->assertSame('タイプC・1m', $item->fresh()->memo);
        $this->assertSame($target->id, $item->fresh()->packing_list_id);

        // 公開リストからの取り込みは、公開した時点のメモ（D-136）
        $owner = User::factory()->create();
        $public = PackingList::factory()->for($owner)->create();
        PackingListItem::factory()->for($public)->create(['name' => '牛乳', 'memo' => '低脂肪']);
        $this->publish($public);
        $publicItem = PublicListItem::where('public_list_id', $this->publicId($public))->sole();
        $this->actingAsUser($this->user)->postJson("/api/public/lists/{$this->publicId($public)}/items/import", [
            'item_ids' => [$publicItem->id], 'destination_list_id' => $this->list->id,
        ])->assertCreated();
        $this->assertSame(['低脂肪'], $this->list->items()->where('name', '牛乳')->pluck('memo')->all());
    }

    public function test_重ねてグループにして元に戻すと、見出しに変わった持ち物のメモも戻る(): void
    {
        // D-141：見出しにはメモを引き継がない。D-123 の「元に戻す」は同じ行を戻すので、メモも残る
        $base = $this->item();
        $moved = PackingListItem::factory()->for($this->list)->create(['name' => 'ケーブル', 'memo' => '予備', 'sort_order' => 2]);

        $groupId = $this->actingAsUser($this->user)
            ->postJson("/api/items/{$base->id}/group", ['item_id' => $moved->id])
            ->assertCreated()
            ->assertJsonPath('data.item.memo', '予備')
            ->json('data.group.id');

        $this->actingAsUser($this->user)->deleteJson("/api/items/{$base->id}/group", [
            'group_id' => $groupId, 'item_id' => $moved->id, 'previous_group_id' => null,
        ])->assertOk()
            ->assertJsonPath('data.restored.memo', 'タイプC・1m')
            ->assertJsonPath('data.item.memo', '予備');
    }
}
