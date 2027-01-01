<?php

namespace App\Services;

use App\Enums\PhotoReadingResult;
use App\Exceptions\PhotoReadingFailedException;
use App\Models\AiRequest;
use App\Models\Category;
use App\Models\PackingListGroup;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use SensitiveParameter;

/**
 * 読み取る部品（PhotoReader）の答えの形を確かめ、そのまま登録できる候補に整える（API-99）。
 * 答えは外から来た文字なので、文字数・件数・カテゴリーを信じずに、ここで条件に合わせる（D-310）。
 */
class PhotoReadingNormalizer
{
    // V-04・V-08・V-14：リスト名・項目名・グループ名の長さ
    private const MAX_NAME_LENGTH = 100;

    // V-33：項目のメモの長さ
    private const MAX_MEMO_LENGTH = 200;

    /**
     * 同じ項目があっても、ここではまとめない。使うかどうかは本人が選ぶ（D-307）。
     *
     * @param  array<mixed>  $answer
     * @return array{
     *     result: PhotoReadingResult,
     *     has_unread: bool,
     *     truncated: bool,
     *     title: string|null,
     *     category_id: int|null,
     *     items: list<array{name: string, memo: string|null}>,
     *     groups: list<array{name: string, items: list<array{name: string, memo: string|null}>}>,
     * }
     */
    public function normalize(#[SensitiveParameter] array $answer): array
    {
        $answer = $this->checkShape($answer);

        $items = $this->items($answer['items']);
        $groups = [];
        foreach ($answer['groups'] as $group) {
            $name = $this->line($group['name']);
            $groupItems = $this->items($group['items']);
            if ($name === '' || $name === PackingListGroup::RESERVED_NAME) {
                // V-14：この名前のグループは作れない。中の項目は、グループに入れない項目として残す
                array_push($items, ...$groupItems);
            } elseif ($groupItems !== []) {
                // V-14：リストの中で同じ名前のグループは1つだけ。離れて書いてあっても1つにまとめる
                $groups[$name] = ['name' => $name, 'items' => [...($groups[$name]['items'] ?? []), ...$groupItems]];
            }
        }
        $count = $this->count($items, $groups);
        [$items, $groups] = $this->limit($items, array_values($groups));

        return [
            'result' => match (true) {
                $count > 0 => PhotoReadingResult::Ok,
                $answer['is_readable'] => PhotoReadingResult::NoItems,
                default => PhotoReadingResult::Unreadable,
            },
            'has_unread' => $answer['has_unread'],
            'truncated' => $this->count($items, $groups) < $count,
            'title' => $this->nullIfEmpty($this->line($answer['title'] ?? '')),
            'category_id' => $this->categoryId($answer['category'] ?? null),
            'items' => $items,
            'groups' => $groups,
        ];
    }

    /**
     * 決めた形と違う答えは、読み取れなかったものとして扱う（422 ai_read_failed）。決めていない項目は捨てる。
     *
     * @param  array<mixed>  $answer
     * @return array<string, mixed>
     */
    private function checkShape(#[SensitiveParameter] array $answer): array
    {
        $itemRules = fn (string $path): array => [
            $path => ['present', 'array', 'list'],
            "{$path}.*" => ['required', 'array'],
            "{$path}.*.name" => ['present', 'string'],
            "{$path}.*.memo" => ['nullable', 'string'],
        ];
        $validator = Validator::make($answer, [
            'is_readable' => ['required', 'boolean:strict'],
            'has_unread' => ['required', 'boolean:strict'],
            'title' => ['nullable', 'string'],
            'category' => ['nullable', 'string'],
            ...$itemRules('items'),
            'groups' => ['present', 'array', 'list'],
            'groups.*' => ['required', 'array'],
            'groups.*.name' => ['present', 'string'],
            ...$itemRules('groups.*.items'),
        ]);

        return $validator->fails() ? throw new PhotoReadingFailedException : $validator->validated();
    }

    /**
     * 名前のない項目は登録できないので除く（V-08）。
     *
     * @param  list<array{name: string, memo?: string|null}>  $items
     * @return list<array{name: string, memo: string|null}>
     */
    private function items(array $items): array
    {
        $normalized = array_map(fn (array $item): array => [
            'name' => $this->line($item['name']),
            'memo' => $this->memo($item['memo'] ?? ''),
        ], $items);

        return array_values(array_filter($normalized, fn (array $item): bool => $item['name'] !== ''));
    }

    /**
     * 画面に並ぶ順（グループ、グループに入れない項目）で、上から20グループ・200件までにする。
     *
     * @param  list<array{name: string, memo: string|null}>  $items
     * @param  list<array{name: string, items: list<array{name: string, memo: string|null}>}>  $groups
     * @return array{list<array{name: string, memo: string|null}>, list<array{name: string, items: list<array{name: string, memo: string|null}>}>}
     */
    private function limit(array $items, array $groups): array
    {
        $room = AiRequest::MAX_ITEMS;
        $kept = [];
        foreach (array_slice($groups, 0, PackingListGroup::MAX_PER_LIST) as $group) {
            $groupItems = array_slice($group['items'], 0, $room);
            $room -= count($groupItems);
            if ($groupItems !== []) {
                $kept[] = ['name' => $group['name'], 'items' => $groupItems];
            }
        }

        return [array_slice($items, 0, $room), $kept];
    }

    /**
     * @param  list<mixed>  $items
     * @param  array<array{items: list<mixed>}>  $groups
     */
    private function count(array $items, array $groups): int
    {
        return count($items) + array_sum(array_map(fn (array $group): int => count($group['items']), $groups));
    }

    /**
     * V-04・V-08・V-14：名前の途中の改行・タブは使えないので、空白にする。
     */
    private function line(string $text): string
    {
        // タブ・LF・VT・FF・CR・NEL・行区切り・段落区切り（NormalizesListText と同じ文字）
        return $this->cut((string) preg_replace('/[\x{09}-\x{0D}\x{85}\x{2028}\x{2029}]+/u', ' ', Str::trim($text)), self::MAX_NAME_LENGTH);
    }

    /**
     * V-33：メモの途中の改行は残し、LF にそろえてから数える。
     */
    private function memo(string $text): ?string
    {
        return $this->nullIfEmpty($this->cut(str_replace(["\r\n", "\r"], "\n", Str::trim($text)), self::MAX_MEMO_LENGTH));
    }

    /**
     * 文字数はコードポイントで数える（C-01）。切った所に空白が残ったら、それも除く。
     */
    private function cut(string $text, int $length): string
    {
        return Str::trim(mb_substr($text, 0, $length));
    }

    // 「0」を消さないよう、空文字だけを null にする
    private function nullIfEmpty(string $text): ?string
    {
        return $text === '' ? null : $text;
    }

    /**
     * 決めた11種類のどれでもなければ null にし、本人に選んでもらう。
     */
    private function categoryId(?string $name): ?int
    {
        return $name === null ? null : Category::pluck('id', 'name')->get(Str::trim($name));
    }
}
