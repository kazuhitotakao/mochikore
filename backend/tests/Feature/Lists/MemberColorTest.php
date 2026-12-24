<?php

namespace Tests\Feature\Lists;

use App\Http\Resources\PackingListItemResource;
use App\Models\PackingList;
use App\Models\PackingListItem;
use App\Models\User;

/**
 * 共同編集のリストで、表示名に添える丸の色の番号（D-266、API-07・10・11・91）。
 * 色は人に付け、同じリストの中では重ならないようにする。利用者のIDは返さない（D-119）。
 */
class MemberColorTest extends ListApiTestCase
{
    /**
     * 1つのテストの中で人を入れ替えて送るので、前の人のログインを残さない。
     */
    protected function actingAsUser(User $user): static
    {
        $this->app['auth']->forgetGuards();

        return parent::actingAsUser($user);
    }

    /**
     * @param  list<int>  $userIds
     * @return array<int, int>
     */
    private function colors(array $userIds): array
    {
        return PackingListItemResource::memberColors(collect($userIds));
    }

    /**
     * 利用者ごとに決まった番号（IDを色の数で割った余り）が同じになる2人。IDの小さいほうが先。
     *
     * @return array{User, User}
     */
    private function twoPeopleWithSameNumber(): array
    {
        $people = collect();
        // 余りは色の数だけなので、色の数より1人多く作れば必ず重なる
        for ($i = 0; $i <= PackingList::MEMBER_COLORS; $i++) {
            $user = User::factory()->create(['display_name' => 'ひと'.$i]);
            $same = $people->first(fn (User $other) => $other->id % PackingList::MEMBER_COLORS === $user->id % PackingList::MEMBER_COLORS);
            if ($same !== null) {
                return [$same, $user];
            }
            $people->push($user);
        }

        $this->fail('同じ番号の2人を作れなかった');
    }

    /**
     * @return array{PackingList, PackingListItem} $owner のリストに $member を入れ、$member が足した項目を1件置く
     */
    private function sharedList(User $owner, User $member): array
    {
        $list = PackingList::factory()->for($owner)->create();
        $list->members()->create(['user_id' => $member->id]);
        $item = PackingListItem::factory()->for($list)->create(['name' => '牛乳', 'edited_by' => $member->id]);

        return [$list, $item];
    }

    public function test_色の番号は人ごとに決まり、同じリストの中で重なったら次の番号へずらす(): void
    {
        // 重ならなければ、利用者ごとに決まった番号のまま
        $this->assertSame([6 => 0, 7 => 1, 11 => 5], $this->colors([6, 7, 11]));

        // 同じ番号の人がいたら、IDの小さい人を先に決め、あとの人は空いている次の番号へ
        $this->assertSame([6 => 0, 12 => 1], $this->colors([12, 6]));
        // ずらした先がふさがっていたら、さらに次へ。最後の番号の次は最初へ戻る
        $this->assertSame([6 => 0, 7 => 1, 12 => 2], $this->colors([12, 7, 6]));
        $this->assertSame([5 => 5, 6 => 0, 11 => 1], $this->colors([11, 6, 5]));
    }

    public function test_同じ顔ぶれなら、渡す順番が違っても同じ色になる(): void
    {
        $this->assertSame($this->colors([6, 12, 18]), $this->colors([18, 6, 12]));
        // IDの大きい人が加わっても、小さい人の色は変わらない
        $this->assertSame([6 => 0, 12 => 1], array_slice($this->colors([6, 12, 13]), 0, 2, true));
    }

    public function test_色の数までは重ならず、それより多いリストではあとの人から重なる(): void
    {
        $six = $this->colors([6, 12, 18, 24, 30, 36]);
        $this->assertSame([0, 1, 2, 3, 4, 5], array_values($six));

        // 所有者を入れて10人まで（D-119）。7人目からは、利用者ごとに決まった番号をそのまま使う
        $ten = $this->colors([6, 12, 18, 24, 30, 36, 42, 43, 44, 45]);
        $this->assertSame([0, 1, 2, 3, 4, 5, 0, 1, 2, 3], array_values($ten));
        $this->assertLessThan(PackingList::MEMBER_COLORS, max($ten));
    }

    public function test_表示名と色の番号だけを返し、同じ番号の2人でも色が分かれる(): void
    {
        [$first, $second] = $this->twoPeopleWithSameNumber();
        [$list, $item] = $this->sharedList($first, $second);
        $number = $first->id % PackingList::MEMBER_COLORS;

        // API-07：追加・変えた人。表示名と色の番号だけで、利用者のIDなどは返さない（D-119）
        $this->actingAsUser($first)->getJson("/api/lists/{$list->id}")->assertOk()
            ->assertJsonPath('data.items.0.edited_by', ['display_name' => $second->display_name, 'color' => ($number + 1) % PackingList::MEMBER_COLORS]);

        // API-11：チェックした人。チェックを変える応答にも同じ形で返す
        $this->actingAsUser($first)->patchJson("/api/items/{$item->id}", ['is_checked' => true])->assertOk()
            ->assertJsonPath('data.checked_by', ['display_name' => $first->display_name, 'color' => $number]);

        // API-91：チェックの履歴も同じ形
        $this->actingAsUser($second)->getJson("/api/items/{$item->id}/check-history")->assertOk()
            ->assertJsonPath('data.0.checked_by', ['display_name' => $first->display_name, 'color' => $number]);
    }

    public function test_所有者が入れ替わったリストでも、同じ人は同じ色になる(): void
    {
        [$first, $second] = $this->twoPeopleWithSameNumber();
        // 1つ目は $first のリストに $second が参加、2つ目は $second のリストに $first が参加
        [$mine, $itemInMine] = $this->sharedList($first, $second);
        [$theirs, $itemInTheirs] = $this->sharedList($second, $first);

        // どちらのリストでも、足した人（メンバーの側）に同じ人の同じ色を返す
        $secondColor = $this->actingAsUser($first)->getJson("/api/lists/{$mine->id}")->assertOk()->json('data.items.0.edited_by.color');
        $firstColor = $this->actingAsUser($first)->getJson("/api/lists/{$theirs->id}")->assertOk()->json('data.items.0.edited_by.color');
        $this->assertNotSame($firstColor, $secondColor);

        // 所有者の側がチェックしても、その人の色は変わらない
        $this->actingAsUser($first)->patchJson("/api/items/{$itemInMine->id}", ['is_checked' => true])->assertOk()
            ->assertJsonPath('data.checked_by.color', $firstColor);
        $this->actingAsUser($second)->patchJson("/api/items/{$itemInTheirs->id}", ['is_checked' => true])->assertOk()
            ->assertJsonPath('data.checked_by.color', $secondColor);
    }

    public function test_個人用のリストでは、色の番号も返さない(): void
    {
        $user = User::factory()->create();
        $list = PackingList::factory()->for($user)->create();
        PackingListItem::factory()->for($list)->create(['edited_by' => $user->id]);

        $this->actingAsUser($user)->getJson("/api/lists/{$list->id}")->assertOk()
            ->assertJsonPath('data.items.0.edited_by', null)
            ->assertJsonPath('data.items.0.checked_by', null)
            // D-268：リスト名の下に出すメンバーも返さない
            ->assertJsonPath('data.members', []);
    }

    public function test_共同編集のリストは、所有者とメンバー全員の表示名と色を、所有者・参加した順で返す(): void
    {
        [$first, $second] = $this->twoPeopleWithSameNumber();
        // 所有者のほうがIDが大きくても、所有者を先に並べる。何も操作していないメンバーも入れる
        $list = PackingList::factory()->for($second)->create();
        $third = User::factory()->create(['display_name' => 'あとから']);
        $list->members()->create(['user_id' => $third->id]);
        $list->members()->create(['user_id' => $first->id]);
        $colors = $this->colors([$first->id, $second->id, $third->id]);

        // D-268：表示名と色の番号だけで、利用者のIDなどは返さない（D-119）。見る人が誰でも同じ並び・同じ色
        $expected = [
            ['display_name' => $second->display_name, 'color' => $colors[$second->id]],
            ['display_name' => $third->display_name, 'color' => $colors[$third->id]],
            ['display_name' => $first->display_name, 'color' => $colors[$first->id]],
        ];
        $this->actingAsUser($second)->getJson("/api/lists/{$list->id}")->assertOk()
            ->assertJsonPath('data.members', $expected);
        $this->actingAsUser($first)->getJson("/api/lists/{$list->id}")->assertOk()
            ->assertJsonPath('data.members', $expected);
    }

    public function test_メンバーの色は、項目の行の人の色と同じ(): void
    {
        [$first, $second] = $this->twoPeopleWithSameNumber();
        [$list] = $this->sharedList($first, $second);

        $data = $this->actingAsUser($first)->getJson("/api/lists/{$list->id}")->assertOk()->json('data');
        $this->assertSame($data['items'][0]['edited_by'], $data['members'][1]);
    }
}
