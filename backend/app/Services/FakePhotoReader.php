<?php

namespace App\Services;

use App\Enums\FakePhotoScene;
use App\Exceptions\PhotoReadingFailedException;
use Closure;
use Illuminate\Support\Sleep;
use SensitiveParameter;

/**
 * 仮の読み取り（D-305）。写真は見ずに、場面（FakePhotoScene）ごとに決まった見本を返す。外部へは何も送らない。
 */
class FakePhotoReader implements PhotoReader
{
    /**
     * 「時間がかかる」場面で待つ秒数。ほかのAPIを待つ長さ（10秒）より長くし、この読み取りだけ長く待つことを確かめられるようにする。
     */
    private const SLOW_SECONDS = 20;

    public function provider(): string
    {
        return PhotoReadingAccess::FAKE_READER;
    }

    public function model(): ?string
    {
        return null;
    }

    public function isCounted(): bool
    {
        return false;
    }

    public function estimatedCostYen(): float
    {
        return 0;
    }

    public function read(#[SensitiveParameter] string $jpeg, Closure $recordUsage): array
    {
        return match (FakePhotoScene::current()) {
            FakePhotoScene::Partial => [...$this->schoolTrip(), 'has_unread' => true],
            FakePhotoScene::NoItems => $this->answer(),
            FakePhotoScene::Unreadable => [...$this->answer(), 'is_readable' => false, 'has_unread' => true],
            FakePhotoScene::Many => $this->tooMany(),
            FakePhotoScene::Duplicates => $this->shopping(),
            FakePhotoScene::Error => throw new PhotoReadingFailedException,
            FakePhotoScene::Slow => $this->slowSchoolTrip(),
            // 上限の場面は、読み取る前に PhotoReadingAccess が断るので、ここには来ない
            FakePhotoScene::Ok, FakePhotoScene::DailyLimit, FakePhotoScene::MonthlyLimit => $this->schoolTrip(),
        };
    }

    /**
     * 園のお便り。グループに入れる項目・入れない項目・メモのある項目が1回で見えるようにする。
     *
     * @return array<string, mixed>
     */
    private function schoolTrip(): array
    {
        return $this->answer('遠足の持ち物', '保育園・学校', [
            $this->item('ビニール袋', '2枚'),
            $this->item('レジャーシート'),
        ], [
            ['name' => '食事', 'items' => [$this->item('お弁当'), $this->item('水筒')]],
            ['name' => '衣類', 'items' => [$this->item('着替え', '2組'), $this->item('カッパ', '雨天時のみ')]],
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    private function slowSchoolTrip(): array
    {
        Sleep::for(self::SLOW_SECONDS)->seconds();

        return $this->schoolTrip();
    }

    /**
     * 買い物のメモ。名前もメモも同じ項目が2つ（のり）・3つ（スポンジ）あり、名前だけ同じ項目（しょうゆ）はメモが違う。
     *
     * @return array<string, mixed>
     */
    private function shopping(): array
    {
        return $this->answer('買い物メモ', '買い物', [
            $this->item('食パン', '6枚'),
            $this->item('牛乳'),
            $this->item('しょうゆ', '減塩'),
            $this->item('しょうゆ'),
            $this->item('のり'),
            $this->item('のり'),
        ], [
            ['name' => '掃除用品', 'items' => [$this->item('スポンジ'), $this->item('スポンジ'), $this->item('スポンジ')]],
        ]);
    }

    /**
     * 22グループ・225件。20グループと200件の、どちらの上限にも収まらない。
     *
     * @return array<string, mixed>
     */
    private function tooMany(): array
    {
        $items = fn (string $name, int $count): array => array_map(
            fn (int $number): array => $this->item("{$name}{$number}"),
            range(1, $count),
        );

        return $this->answer('備品の一覧', '仕事・通勤', $items('その他の備品', 5), array_map(
            fn (int $number): array => ['name' => "棚{$number}", 'items' => $items("棚{$number}の備品", 10)],
            range(1, 22),
        ));
    }

    /**
     * @param  list<array{name: string, memo: string|null}>  $items
     * @param  list<array{name: string, items: list<array{name: string, memo: string|null}>}>  $groups
     * @return array<string, mixed>
     */
    private function answer(?string $title = null, ?string $category = null, array $items = [], array $groups = []): array
    {
        return [
            'is_readable' => true,
            'has_unread' => false,
            'title' => $title,
            'category' => $category,
            'items' => $items,
            'groups' => $groups,
        ];
    }

    /**
     * @return array{name: string, memo: string|null}
     */
    private function item(string $name, ?string $memo = null): array
    {
        return ['name' => $name, 'memo' => $memo];
    }
}
